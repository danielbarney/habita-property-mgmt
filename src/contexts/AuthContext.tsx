import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  User,
  onAuthStateChanged,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile as firebaseUpdateProfile,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../lib/firebase';
import { setAnalyticsUserContext, trackEvent } from '../lib/analytics';
import { deleteStoragePath, uploadUserAvatarToStorage } from '../lib/attachments';
import {
  FIELD_LIMITS,
  MemberDoc,
  PendingAttachment,
  PropertyDoc,
  PropertyInviteDoc,
  PropertySummary,
  UserProfile,
} from '../types/models';

export interface UserProfileUpdateInput {
  name: string;
  phone?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  avatarFile?: PendingAttachment | null;
  removePhoto?: boolean;
}

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  userProperties: PropertySummary[];
  pendingInvites: PropertyInviteDoc[];
  authReady: boolean;
  loading: boolean;
  needsEmailVerification: boolean;
  connectionError: string | null;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  checkEmailVerification: () => Promise<boolean>;
  signOut: () => Promise<void>;
  refreshUserProperties: () => Promise<void>;
  retryConnection: () => void;
  acceptInvite: (invite: PropertyInviteDoc) => Promise<void>;
  updateUserProfile: (updates: UserProfileUpdateInput) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate();
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [userProperties, setUserProperties] = useState<PropertySummary[]>([]);
  const [pendingInvites, setPendingInvites] = useState<PropertyInviteDoc[]>([]);
  const [authReady, setAuthReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [needsEmailVerification, setNeedsEmailVerification] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  // Loads each property AND its canonical /members/{uid} record (single source of truth, zero role drift)
  const loadPropertiesForUser = useCallback(async (uid: string, propertyIds: string[]) => {
    const uniqueIds = Array.from(new Set(propertyIds || [])).slice(0, FIELD_LIMITS.PROPERTY_IDS_MAX);
    if (uniqueIds.length === 0) {
      setUserProperties([]);
      return;
    }

    const results = await Promise.all(
      uniqueIds.map(async (propId) => {
        try {
          const [propSnap, memberSnap] = await Promise.all([
            getDoc(doc(db, 'properties', propId)),
            getDoc(doc(db, 'properties', propId, 'members', uid)),
          ]);
          if (!propSnap.exists() || !memberSnap.exists()) return null;

          const pData = propSnap.data();
          const mData = memberSnap.data();

          const property: PropertyDoc = {
            id: propSnap.id,
            name: pData.name,
            address: pData.address,
            accentColor: pData.accentColor || '#1e293b',
            coverImage: pData.coverImage || '',
            coverImagePath: pData.coverImagePath || '',
            createdAt: pData.createdAt ?? null,
            createdBy: pData.createdBy,
          };

          const member: MemberDoc = {
            uid: memberSnap.id,
            name: mData.name,
            email: mData.email,
            phone: typeof mData.phone === 'string' ? mData.phone : '',
            role: mData.role,
            unitNumber: mData.unitNumber || '',
            status: mData.status || 'active',
            inviteId: mData.inviteId,
            joinedAt: mData.joinedAt ?? null,
          };

          return { property, member } satisfies PropertySummary;
        } catch {
          return null;
        }
      })
    );

    setUserProperties(results.filter((item): item is PropertySummary => item !== null));
  }, []);

  const loadPendingInvites = useCallback(async (email: string) => {
    if (!email) {
      setPendingInvites([]);
      return;
    }
    const normalized = email.toLowerCase();
    try {
      const q = query(
        collection(db, 'propertyInvites'),
        where('email', '==', normalized),
        limit(25)
      );
      const snap = await getDocs(q);
      const invites = snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as PropertyInviteDoc))
        .filter((inv) => inv.status === 'pending');
      setPendingInvites(invites);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, 'propertyInvites');
      } catch (formatted) {
        setConnectionError(formatted instanceof Error ? formatted.message : String(formatted));
      }
    }
  }, []);

  useEffect(() => {
    let unsubProfile: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      if (unsubProfile) {
        unsubProfile();
        unsubProfile = null;
      }

      setFirebaseUser(user);
      setAuthReady(true);
      setConnectionError(null);

      if (!user) {
        setProfile(null);
        setUserProperties([]);
        setPendingInvites([]);
        setNeedsEmailVerification(false);
        setLoading(false);
        return;
      }

      if (!user.emailVerified) {
        setProfile(null);
        setUserProperties([]);
        setPendingInvites([]);
        setNeedsEmailVerification(true);
        setLoading(false);
        return;
      }

      setNeedsEmailVerification(false);
      const userPath = `users/${user.uid}`;
      const userRef = doc(db, 'users', user.uid);

      try {
        const existing = await getDoc(userRef);
        if (!existing.exists()) {
          const safeName = (user.displayName || user.email?.split('@')[0] || 'Usuario')
            .trim()
            .slice(0, FIELD_LIMITS.NAME_MAX);
          const safeEmail = (user.email || '').trim().toLowerCase().slice(0, FIELD_LIMITS.EMAIL_MAX);
          await setDoc(userRef, {
            name: safeName,
            email: safeEmail,
            propertyIds: [],
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.WRITE, userPath);
        } catch (formatted) {
          setConnectionError(formatted instanceof Error ? formatted.message : String(formatted));
          setLoading(false);
          return;
        }
      }

      let lastLoadedPropsKey: string | null = null;
      let lastLoadedInvitesEmail: string | null = null;

      unsubProfile = onSnapshot(
        userRef,
        async (snap) => {
          setConnectionError(null);
          if (!snap.exists()) {
            setLoading(false);
            return;
          }
          const data = snap.data();
          const userProfile: UserProfile = {
            uid: user.uid,
            name: data.name || user.displayName || 'Usuario',
            email: (data.email || user.email || '').toLowerCase(),
            propertyIds: Array.isArray(data.propertyIds) ? data.propertyIds : [],
            phone: typeof data.phone === 'string' ? data.phone : '',
            emergencyContactName:
              typeof data.emergencyContactName === 'string' ? data.emergencyContactName : '',
            emergencyContactPhone:
              typeof data.emergencyContactPhone === 'string' ? data.emergencyContactPhone : '',
            photoUrl: typeof data.photoUrl === 'string' ? data.photoUrl : '',
            photoPath: typeof data.photoPath === 'string' ? data.photoPath : '',
            createdAt: data.createdAt ?? null,
            updatedAt: data.updatedAt ?? null,
          };
          setProfile(userProfile);

          const propsKey = JSON.stringify(userProfile.propertyIds);
          const tasks: Promise<void>[] = [];
          if (propsKey !== lastLoadedPropsKey) {
            lastLoadedPropsKey = propsKey;
            tasks.push(loadPropertiesForUser(user.uid, userProfile.propertyIds));
          }
          if (userProfile.email !== lastLoadedInvitesEmail) {
            lastLoadedInvitesEmail = userProfile.email;
            tasks.push(
              userProfile.email ? loadPendingInvites(userProfile.email) : Promise.resolve()
            );
          }
          if (tasks.length > 0) {
            await Promise.all(tasks);
          }
          setLoading(false);
        },
        (err) => {
          try {
            handleFirestoreError(err, OperationType.GET, userPath);
          } catch (formatted) {
            setConnectionError(formatted instanceof Error ? formatted.message : String(formatted));
            setLoading(false);
          }
        }
      );
    });

    return () => {
      unsubAuth();
      if (unsubProfile) unsubProfile();
    };
  }, [loadPropertiesForUser, loadPendingInvites, retryCount]);

  const signInWithGoogle = useCallback(async () => {
    await signInWithPopup(auth, googleProvider);
    trackEvent('login', { method: 'google' });
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email.trim(), password);
    trackEvent('login', { method: 'password' });
  }, []);

  const resendVerificationEmail = useCallback(async () => {
    if (!auth.currentUser) return;
    await sendEmailVerification(auth.currentUser);
  }, []);

  const checkEmailVerification = useCallback(async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    await auth.currentUser.reload();
    if (auth.currentUser.emailVerified) {
      await auth.currentUser.getIdToken(true);
      setNeedsEmailVerification(false);
      setLoading(true);
      setRetryCount((c) => c + 1);
      return true;
    }
    return false;
  }, []);

  const signOut = useCallback(async () => {
    setProfile(null);
    setUserProperties([]);
    setPendingInvites([]);
    setNeedsEmailVerification(false);
    setConnectionError(null);
    setAnalyticsUserContext({ role: null, propertyId: null });
    navigate('/', { replace: true });
    await firebaseSignOut(auth);
  }, [navigate]);

  const refreshUserProperties = useCallback(async () => {
    if (!profile) return;
    await loadPropertiesForUser(profile.uid, profile.propertyIds);
    await loadPendingInvites(profile.email);
  }, [profile, loadPropertiesForUser, loadPendingInvites]);

  const acceptInvite = useCallback(
    async (invite: PropertyInviteDoc) => {
      if (!profile) return;
      const batch = writeBatch(db);

      const inviteRef = doc(db, 'propertyInvites', invite.id);
      const memberRef = doc(db, 'properties', invite.propertyId, 'members', profile.uid);
      const userRef = doc(db, 'users', profile.uid);

      const nextPropertyIds = Array.from(new Set([...profile.propertyIds, invite.propertyId])).slice(
        0,
        FIELD_LIMITS.PROPERTY_IDS_MAX
      );

      batch.update(inviteRef, { status: 'accepted' });
      batch.set(memberRef, {
        uid: profile.uid,
        name: profile.name.slice(0, FIELD_LIMITS.NAME_MAX),
        email: profile.email.toLowerCase().slice(0, FIELD_LIMITS.EMAIL_MAX),
        phone: (profile.phone || '').slice(0, FIELD_LIMITS.PHONE_MAX),
        role: invite.role,
        unitNumber: (invite.unitNumber || '').slice(0, FIELD_LIMITS.UNIT_NUMBER_MAX),
        status: 'active',
        inviteId: invite.id,
        joinedAt: serverTimestamp(),
      });
      batch.update(userRef, {
        propertyIds: nextPropertyIds,
        updatedAt: serverTimestamp(),
      });

      try {
        await batch.commit();
        trackEvent('invite_accepted', { role: invite.role });
        setPendingInvites((prev) => prev.filter((item) => item.id !== invite.id));
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `propertyInvites/${invite.id}`);
      }
    },
    [profile]
  );

  const updateUserProfile = useCallback(
    async (updates: UserProfileUpdateInput) => {
      if (!profile) return;

      const safeName = updates.name.trim().slice(0, FIELD_LIMITS.NAME_MAX);
      if (!safeName) {
        throw new Error('Por favor, ingresa tu nombre completo.');
      }

      const safePhone = (updates.phone ?? '').trim().slice(0, FIELD_LIMITS.PHONE_MAX);
      const safeEmergencyName = (updates.emergencyContactName ?? '')
        .trim()
        .slice(0, FIELD_LIMITS.NAME_MAX);
      const safeEmergencyPhone = (updates.emergencyContactPhone ?? '')
        .trim()
        .slice(0, FIELD_LIMITS.PHONE_MAX);

      let uploadedAvatar: { url: string; storagePath: string } | null = null;
      if (updates.avatarFile) {
        uploadedAvatar = await uploadUserAvatarToStorage(profile.uid, updates.avatarFile);
      }

      const payload: Record<string, unknown> = {
        name: safeName,
        updatedAt: serverTimestamp(),
      };

      if (safePhone !== (profile.phone || '')) {
        payload.phone = safePhone;
      }
      if (safeEmergencyName !== (profile.emergencyContactName || '')) {
        payload.emergencyContactName = safeEmergencyName;
      }
      if (safeEmergencyPhone !== (profile.emergencyContactPhone || '')) {
        payload.emergencyContactPhone = safeEmergencyPhone;
      }
      if (uploadedAvatar) {
        payload.photoUrl = uploadedAvatar.url;
        payload.photoPath = uploadedAvatar.storagePath;
      } else if (updates.removePhoto && (profile.photoUrl || profile.photoPath)) {
        payload.photoUrl = '';
        payload.photoPath = '';
      }

      const userPath = `users/${profile.uid}`;
      try {
        await updateDoc(doc(db, 'users', profile.uid), payload);
      } catch (err) {
        if (uploadedAvatar) {
          await deleteStoragePath(uploadedAvatar.storagePath);
        }
        handleFirestoreError(err, OperationType.UPDATE, userPath);
      }

      // Clean up previous avatar in Storage after Firestore succeeds
      if (
        profile.photoPath &&
        (uploadedAvatar || updates.removePhoto) &&
        profile.photoPath !== uploadedAvatar?.storagePath
      ) {
        await deleteStoragePath(profile.photoPath);
      }

      // Best-effort sync to Firebase Auth display profile
      if (auth.currentUser) {
        const authUpdates: { displayName?: string; photoURL?: string | null } = {
          displayName: safeName,
        };
        if (uploadedAvatar) {
          authUpdates.photoURL = uploadedAvatar.url;
        } else if (updates.removePhoto) {
          authUpdates.photoURL = null;
        }
        await firebaseUpdateProfile(auth.currentUser, authUpdates).catch(() => {
          // Non-blocking auth displayName sync
        });
      }

      // Best-effort sync of display name and phone across all property membership records
      const nameChanged = safeName !== profile.name;
      const phoneChanged = safePhone !== (profile.phone || '');
      if ((nameChanged || phoneChanged) && profile.propertyIds.length > 0) {
        const memberSyncPayload: Record<string, string> = {};
        if (nameChanged) memberSyncPayload.name = safeName;
        if (phoneChanged) memberSyncPayload.phone = safePhone;
        await Promise.allSettled(
          profile.propertyIds.map((propId) =>
            updateDoc(doc(db, 'properties', propId, 'members', profile.uid), memberSyncPayload)
          )
        );
        await loadPropertiesForUser(profile.uid, profile.propertyIds);
      }
    },
    [profile, loadPropertiesForUser]
  );

  const retryConnection = useCallback(() => {
    setConnectionError(null);
    setLoading(true);
    setRetryCount((c) => c + 1);
  }, []);

  const contextValue = useMemo<AuthContextValue>(
    () => ({
      firebaseUser,
      profile,
      userProperties,
      pendingInvites,
      authReady,
      loading,
      needsEmailVerification,
      connectionError,
      signInWithGoogle,
      signInWithEmail,
      resendVerificationEmail,
      checkEmailVerification,
      signOut,
      refreshUserProperties,
      retryConnection,
      acceptInvite,
      updateUserProfile,
    }),
    [
      firebaseUser,
      profile,
      userProperties,
      pendingInvites,
      authReady,
      loading,
      needsEmailVerification,
      connectionError,
      signInWithGoogle,
      signInWithEmail,
      resendVerificationEmail,
      checkEmailVerification,
      signOut,
      refreshUserProperties,
      retryConnection,
      acceptInvite,
      updateUserProfile,
    ]
  );

  return <AuthContext.Provider value={contextValue}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextValue => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
};
