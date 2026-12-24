import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { setAnalyticsUserContext } from '../lib/analytics';
import { toFriendlyAppError } from '../lib/friendlyErrors';
import { MemberDoc, PropertyDoc, Role } from '../types/models';
import { useAuth } from './AuthContext';

interface PropertyContextValue {
  propertyId: string;
  property: PropertyDoc | null;
  member: MemberDoc | null;
  role: Role | null;
  isAdmin: boolean;
  isStaffOrAdmin: boolean;
  loading: boolean;
  error: string | null;
}

const PropertyContext = createContext<PropertyContextValue | undefined>(undefined);

export const PropertyProvider: React.FC<{
  propertyId: string;
  children: React.ReactNode;
}> = ({ propertyId, children }) => {
  const { firebaseUser, authReady } = useAuth();
  const [property, setProperty] = useState<PropertyDoc | null>(null);
  const [member, setMember] = useState<MemberDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const uid = firebaseUser?.uid ?? null;

  useEffect(() => {
    // STRICT TENANT ISOLATION:
    // Synchronously clear all previous property state before attaching listeners for the new propertyId.
    setProperty(null);
    setMember(null);
    setError(null);
    setLoading(true);
    document.documentElement.style.setProperty('--property-accent', '#1e293b');

    if (!authReady || !uid || !propertyId) {
      setLoading(false);
      return;
    }

    let propertyLoaded = false;
    let memberLoaded = false;
    let cancelled = false;

    const checkReady = () => {
      if (!cancelled && propertyLoaded && memberLoaded) {
        setLoading(false);
      }
    };

    const unsubMember = onSnapshot(
      doc(db, 'properties', propertyId, 'members', uid),
      (snap) => {
        if (cancelled) return;
        memberLoaded = true;
        if (!snap.exists()) {
          setMember(null);
          setError('No tienes una membresía activa para acceder a esta propiedad.');
          checkReady();
          return;
        }
        const data = snap.data();
        const nextMember: MemberDoc = {
          uid: snap.id,
          name: data.name,
          email: data.email,
          phone: typeof data.phone === 'string' ? data.phone : '',
          role: data.role,
          unitNumber: data.unitNumber || '',
          status: data.status || 'active',
          inviteId: data.inviteId,
          joinedAt: data.joinedAt ?? null,
        };
        setMember(nextMember);

        if (nextMember.status === 'invited') {
          void updateDoc(snap.ref, { status: 'active' }).catch(() => {
            // Non-blocking activation
          });
        }
        checkReady();
      },
      (err) => {
        if (cancelled) return;
        memberLoaded = true;
        setMember(null);
        setError(
          err.code === 'permission-denied'
            ? 'Tu cuenta no tiene acceso a esta propiedad.'
            : toFriendlyAppError(err, 'No se pudo cargar esta propiedad en este momento.')
        );
        checkReady();
      }
    );

    const unsubProperty = onSnapshot(
      doc(db, 'properties', propertyId),
      (snap) => {
        if (cancelled) return;
        propertyLoaded = true;
        if (!snap.exists()) {
          setProperty(null);
          setError('No se encontró este espacio de propiedad.');
          checkReady();
          return;
        }
        const data = snap.data();
        const accent = data.accentColor || '#1e293b';
        document.documentElement.style.setProperty('--property-accent', accent);
        setProperty({
          id: snap.id,
          name: data.name,
          address: data.address,
          accentColor: accent,
          coverImage: data.coverImage || '',
          coverImagePath: data.coverImagePath || '',
          createdAt: data.createdAt ?? null,
          createdBy: data.createdBy,
        });
        checkReady();
      },
      (err) => {
        if (cancelled) return;
        propertyLoaded = true;
        setProperty(null);
        setError(
          err.code === 'permission-denied'
            ? 'Tu cuenta no tiene acceso a esta propiedad.'
            : toFriendlyAppError(err, 'No se pudo cargar esta propiedad en este momento.')
        );
        checkReady();
      }
    );

    return () => {
      cancelled = true;
      unsubMember();
      unsubProperty();
    };
  }, [propertyId, uid, authReady]);

  const role = member?.role ?? null;
  const isAdmin = role === 'admin';
  const isStaffOrAdmin = role === 'admin' || role === 'staff';

  useEffect(() => {
    setAnalyticsUserContext({ role, propertyId: propertyId || null });
    return () => {
      setAnalyticsUserContext({ role: null, propertyId: null });
    };
  }, [propertyId, role]);

  const contextValue = useMemo<PropertyContextValue>(
    () => ({
      propertyId,
      property,
      member,
      role,
      isAdmin,
      isStaffOrAdmin,
      loading,
      error,
    }),
    [propertyId, property, member, role, isAdmin, isStaffOrAdmin, loading, error]
  );

  return <PropertyContext.Provider value={contextValue}>{children}</PropertyContext.Provider>;
};

export const useProperty = (): PropertyContextValue => {
  const ctx = useContext(PropertyContext);
  if (!ctx) throw new Error('useProperty must be used inside PropertyProvider');
  return ctx;
};
