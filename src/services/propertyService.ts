import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { classifyAttachmentMime, trackEvent } from '../lib/analytics';
import {
  deleteAttachmentFromStorage,
  deleteStoragePath,
  uploadAttachmentToStorage,
  uploadPaymentReceiptToStorage,
} from '../lib/attachments';
import {
  AttachmentMeta,
  CommunityCommentDoc,
  CommunityRequestCategory,
  ExpenseCategory,
  FIELD_LIMITS,
  FinancialEgressItem,
  FinancialIngressItem,
  FinancialReportStatus,
  PaymentDoc,
  PaymentStatus,
  PendingAttachment,
  PollVoteDoc,
  Role,
  TicketCategory,
  TicketCommentDoc,
  TicketPriority,
  TicketStatus,
  TicketType,
  UserProfile,
} from '../types/models';

function clampString(value: string, max: number): string {
  return value.trim().slice(0, max);
}

function sanitizeHexColor(color: string): string {
  return FIELD_LIMITS.HEX_COLOR_PATTERN.test(color) ? color : '#1e293b';
}

export async function updatePropertySettings(
  propertyId: string,
  updates: {
    name: string;
    address: string;
    accentColor: string;
    coverPhoto?: PendingAttachment | null;
    removeCoverImage?: boolean;
    existingCoverImagePath?: string;
  }
) {
  const path = `properties/${propertyId}`;
  let uploadedCover: AttachmentMeta | null = null;

  if (updates.coverPhoto) {
    uploadedCover = await uploadAttachmentToStorage(propertyId, 'cover', updates.coverPhoto);
  }

  const payload: Record<string, unknown> = {
    name: clampString(updates.name, FIELD_LIMITS.NAME_MAX),
    address: clampString(updates.address, FIELD_LIMITS.ADDRESS_MAX),
    accentColor: sanitizeHexColor(updates.accentColor),
  };

  if (uploadedCover) {
    payload.coverImage = (uploadedCover.url || '').slice(0, FIELD_LIMITS.COVER_IMAGE_MAX);
    payload.coverImagePath = (uploadedCover.storagePath || '').slice(
      0,
      FIELD_LIMITS.ATTACHMENT_PATH_MAX
    );
  } else if (updates.removeCoverImage) {
    payload.coverImage = '';
    payload.coverImagePath = '';
  }

  try {
    await updateDoc(doc(db, 'properties', propertyId), payload);
  } catch (err) {
    if (uploadedCover) {
      await deleteAttachmentFromStorage(uploadedCover);
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }

  // Clean up previous cover photo in Storage after Firestore has updated cleanly
  if (
    updates.existingCoverImagePath &&
    (uploadedCover || updates.removeCoverImage) &&
    updates.existingCoverImagePath !== uploadedCover?.storagePath
  ) {
    await deleteStoragePath(updates.existingCoverImagePath);
  }
}

export async function deletePropertyWorkspace(propertyId: string, user: UserProfile) {
  const path = `properties/${propertyId}`;
  try {
    // Clean up nested comments (and any stored evidence photos) under each ticket before removing tickets
    const ticketsSnap = await getDocs(collection(db, 'properties', propertyId, 'tickets'));
    for (const ticketDoc of ticketsSnap.docs) {
      const commentsSnap = await getDocs(
        collection(db, 'properties', propertyId, 'tickets', ticketDoc.id, 'comments')
      );
      if (!commentsSnap.empty) {
        for (const cd of commentsSnap.docs) {
          const cData = cd.data();
          if (cData?.beforePhoto?.storagePath) {
            await deleteAttachmentFromStorage(cData.beforePhoto as AttachmentMeta);
          }
          if (cData?.afterPhoto?.storagePath) {
            await deleteAttachmentFromStorage(cData.afterPhoto as AttachmentMeta);
          }
        }
        const cBatch = writeBatch(db);
        commentsSnap.docs.forEach((cd) => cBatch.delete(cd.ref));
        await cBatch.commit();
      }
    }

    // Clean up nested comments & votes under each community request
    const requestsSnap = await getDocs(collection(db, 'properties', propertyId, 'requests'));
    for (const reqDoc of requestsSnap.docs) {
      const reqCommentsSnap = await getDocs(
        collection(db, 'properties', propertyId, 'requests', reqDoc.id, 'comments')
      );
      if (!reqCommentsSnap.empty) {
        const rcBatch = writeBatch(db);
        reqCommentsSnap.docs.forEach((cd) => rcBatch.delete(cd.ref));
        await rcBatch.commit();
      }
      const reqVotesSnap = await getDocs(
        collection(db, 'properties', propertyId, 'requests', reqDoc.id, 'votes')
      );
      if (!reqVotesSnap.empty) {
        const rvBatch = writeBatch(db);
        reqVotesSnap.docs.forEach((vd) => rvBatch.delete(vd.ref));
        await rvBatch.commit();
      }
    }

    const subcollections = [
      'units',
      'tickets',
      'requests',
      'announcements',
      'payments',
      'expenses',
      'financialReports',
    ];
    for (const sub of subcollections) {
      const snap = await getDocs(collection(db, 'properties', propertyId, sub));
      if (!snap.empty) {
        if (
          sub === 'tickets' ||
          sub === 'requests' ||
          sub === 'announcements' ||
          sub === 'expenses' ||
          sub === 'payments' ||
          sub === 'financialReports'
        ) {
          for (const d of snap.docs) {
            const docData = d.data();
            if (docData?.attachment?.storagePath) {
              await deleteAttachmentFromStorage(docData.attachment as AttachmentMeta);
            }
            if (docData?.beforePhoto?.storagePath) {
              await deleteAttachmentFromStorage(docData.beforePhoto as AttachmentMeta);
            }
            if (docData?.afterPhoto?.storagePath) {
              await deleteAttachmentFromStorage(docData.afterPhoto as AttachmentMeta);
            }
            if (docData?.receipt?.storagePath) {
              await deleteAttachmentFromStorage(docData.receipt as AttachmentMeta);
            }
          }
        }
        const batch = writeBatch(db);
        snap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    }

    const invitesSnap = await getDocs(
      query(collection(db, 'propertyInvites'), where('propertyId', '==', propertyId))
    );
    if (!invitesSnap.empty) {
      const invBatch = writeBatch(db);
      invitesSnap.docs.forEach((d) => invBatch.delete(d.ref));
      await invBatch.commit();
    }

    const membersSnap = await getDocs(collection(db, 'properties', propertyId, 'members'));
    const otherMembers = membersSnap.docs.filter((d) => d.id !== user.uid);
    if (otherMembers.length > 0) {
      const memBatch = writeBatch(db);
      otherMembers.forEach((d) => memBatch.delete(d.ref));
      await memBatch.commit();
    }

    const propSnap = await getDoc(doc(db, 'properties', propertyId));
    const coverImagePath = propSnap.exists() ? (propSnap.data()?.coverImagePath as string | undefined) : undefined;
    if (coverImagePath) {
      await deleteStoragePath(coverImagePath);
    }

    const finalBatch = writeBatch(db);
    finalBatch.delete(doc(db, 'properties', propertyId, 'members', user.uid));
    finalBatch.delete(doc(db, 'properties', propertyId));
    const nextIds = (user.propertyIds || []).filter((id) => id !== propertyId);
    finalBatch.update(doc(db, 'users', user.uid), {
      propertyIds: nextIds,
      updatedAt: serverTimestamp(),
    });
    await finalBatch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// Units / Residences (every unit requires 1 owner and may have 0 or 1 tenant)
export async function createUnit(
  propertyId: string,
  data: {
    unitNumber: string;
    floor: number;
    owner: { uid: string; name: string; email: string; phone?: string };
    tenant?: { uid: string; name: string; email: string; phone?: string } | null;
    monthlyHoaDues: number;
  }
) {
  const safeOwnerUid = data.owner.uid.trim();
  if (!FIELD_LIMITS.ID_PATTERN.test(safeOwnerUid)) {
    throw new Error('Cada unidad debe tener un dueño válido asignado.');
  }

  const safeTenantUid = data.tenant?.uid.trim() || '';
  if (safeTenantUid && !FIELD_LIMITS.ID_PATTERN.test(safeTenantUid)) {
    throw new Error('Selecciona un inquilino válido o deja la unidad sin inquilino.');
  }
  if (safeTenantUid && safeTenantUid === safeOwnerUid) {
    throw new Error('El dueño y el inquilino de una unidad deben ser miembros distintos.');
  }

  const safeUnitNumber = clampString(data.unitNumber, FIELD_LIMITS.UNIT_NUMBER_MAX);
  const path = `properties/${propertyId}/units`;
  const unitRef = doc(collection(db, 'properties', propertyId, 'units'));

  const batch = writeBatch(db);
  batch.set(unitRef, {
    unitNumber: safeUnitNumber,
    floor: Math.max(-5, Math.min(200, Math.round(Number(data.floor) || 1))),
    ownerUid: safeOwnerUid,
    ownerName: clampString(data.owner.name, FIELD_LIMITS.NAME_MAX),
    ownerEmail: clampString(data.owner.email.toLowerCase(), FIELD_LIMITS.EMAIL_MAX),
    ownerPhone: clampString(data.owner.phone || '', FIELD_LIMITS.PHONE_MAX),
    residentUid: safeTenantUid,
    residentName: safeTenantUid ? clampString(data.tenant?.name || '', FIELD_LIMITS.NAME_MAX) : '',
    residentEmail: safeTenantUid
      ? clampString((data.tenant?.email || '').toLowerCase(), FIELD_LIMITS.EMAIL_MAX)
      : '',
    residentPhone: safeTenantUid ? clampString(data.tenant?.phone || '', FIELD_LIMITS.PHONE_MAX) : '',
    monthlyHoaDues: Math.max(0, Math.min(100000, Number(data.monthlyHoaDues) || 0)),
  });

  batch.update(doc(db, 'properties', propertyId, 'members', safeOwnerUid), {
    unitNumber: safeUnitNumber,
  });

  if (safeTenantUid) {
    batch.update(doc(db, 'properties', propertyId, 'members', safeTenantUid), {
      unitNumber: safeUnitNumber,
    });
  }

  try {
    await batch.commit();
    trackEvent('unit_created', { has_tenant: Boolean(safeTenantUid) });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateUnitAssignments(
  propertyId: string,
  params: {
    unitId: string;
    unitNumber: string;
    floor: number;
    monthlyHoaDues: number;
    owner: { uid: string; name: string; email: string; phone?: string };
    tenant: { uid: string; name: string; email: string; phone?: string } | null;
    clearMemberUids?: string[];
  }
) {
  const safeOwnerUid = params.owner.uid.trim();
  if (!FIELD_LIMITS.ID_PATTERN.test(safeOwnerUid)) {
    throw new Error('Cada unidad debe tener un dueño válido asignado.');
  }

  const safeTenantUid = params.tenant?.uid.trim() || '';
  if (safeTenantUid && !FIELD_LIMITS.ID_PATTERN.test(safeTenantUid)) {
    throw new Error('Selecciona un inquilino válido o deja la unidad sin inquilino.');
  }
  if (safeTenantUid && safeTenantUid === safeOwnerUid) {
    throw new Error('El dueño y el inquilino de una unidad deben ser miembros distintos.');
  }

  const safeUnitNumber = clampString(params.unitNumber, FIELD_LIMITS.UNIT_NUMBER_MAX);
  const path = `properties/${propertyId}/units/${params.unitId}`;
  const unitRef = doc(db, 'properties', propertyId, 'units', params.unitId);

  const batch = writeBatch(db);
  batch.set(unitRef, {
    unitNumber: safeUnitNumber,
    floor: Math.max(-5, Math.min(200, Math.round(Number(params.floor) || 1))),
    ownerUid: safeOwnerUid,
    ownerName: clampString(params.owner.name, FIELD_LIMITS.NAME_MAX),
    ownerEmail: clampString(params.owner.email.toLowerCase(), FIELD_LIMITS.EMAIL_MAX),
    ownerPhone: clampString(params.owner.phone || '', FIELD_LIMITS.PHONE_MAX),
    residentUid: safeTenantUid,
    residentName: safeTenantUid ? clampString(params.tenant?.name || '', FIELD_LIMITS.NAME_MAX) : '',
    residentEmail: safeTenantUid
      ? clampString((params.tenant?.email || '').toLowerCase(), FIELD_LIMITS.EMAIL_MAX)
      : '',
    residentPhone: safeTenantUid
      ? clampString(params.tenant?.phone || '', FIELD_LIMITS.PHONE_MAX)
      : '',
    monthlyHoaDues: Math.max(0, Math.min(100000, Number(params.monthlyHoaDues) || 0)),
  });

  batch.update(doc(db, 'properties', propertyId, 'members', safeOwnerUid), {
    unitNumber: safeUnitNumber,
  });

  if (safeTenantUid) {
    batch.update(doc(db, 'properties', propertyId, 'members', safeTenantUid), {
      unitNumber: safeUnitNumber,
    });
  }

  const uniqueClearUids = Array.from(new Set(params.clearMemberUids || [])).filter(
    (uid) =>
      uid &&
      uid !== safeOwnerUid &&
      uid !== safeTenantUid &&
      FIELD_LIMITS.ID_PATTERN.test(uid)
  );
  for (const uid of uniqueClearUids) {
    batch.update(doc(db, 'properties', propertyId, 'members', uid), {
      unitNumber: '',
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteUnit(
  propertyId: string,
  unitId: string,
  options?: { clearMemberUids?: string[] }
) {
  const path = `properties/${propertyId}/units/${unitId}`;
  const batch = writeBatch(db);
  batch.delete(doc(db, 'properties', propertyId, 'units', unitId));

  const uniqueClearUids = Array.from(new Set(options?.clearMemberUids || [])).filter(
    (uid) => uid && FIELD_LIMITS.ID_PATTERN.test(uid)
  );
  for (const uid of uniqueClearUids) {
    batch.update(doc(db, 'properties', propertyId, 'members', uid), {
      unitNumber: '',
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// Maintenance, Requests & Complaints
export async function createTicket(
  propertyId: string,
  data: {
    requestType: TicketType;
    title: string;
    description: string;
    category: TicketCategory;
    priority: TicketPriority;
    unitNumber: string;
    createdBy: string;
    createdByName: string;
    attachment?: PendingAttachment | null;
  }
) {
  const path = `properties/${propertyId}/tickets`;
  let uploadedAttachment: AttachmentMeta | null = null;
  if (data.attachment) {
    uploadedAttachment = await uploadAttachmentToStorage(propertyId, 'tickets', data.attachment);
  }

  const payload: Record<string, unknown> = {
    requestType: data.requestType,
    title: clampString(data.title, FIELD_LIMITS.TICKET_TITLE_MAX),
    description: clampString(data.description, FIELD_LIMITS.TICKET_DESC_MAX),
    category: data.category,
    priority: data.priority,
    status: 'open' satisfies TicketStatus,
    unitNumber: clampString(data.unitNumber || 'Común', FIELD_LIMITS.UNIT_NUMBER_MAX),
    createdBy: data.createdBy,
    createdByName: clampString(data.createdByName, FIELD_LIMITS.NAME_MAX),
    createdAt: serverTimestamp(),
  };
  if (uploadedAttachment) {
    payload.attachment = uploadedAttachment;
  }

  try {
    const refDoc = await addDoc(collection(db, 'properties', propertyId, 'tickets'), payload);
    trackEvent('ticket_created', {
      request_type: data.requestType,
      category: data.category,
      priority: data.priority,
      has_attachment: Boolean(uploadedAttachment),
    });
    return refDoc.id;
  } catch (err) {
    if (uploadedAttachment) {
      await deleteAttachmentFromStorage(uploadedAttachment);
    }
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateTicketWithComment(
  propertyId: string,
  ticketId: string,
  params: {
    status: TicketStatus;
    priority?: TicketPriority;
    comment?: string;
    beforePhoto?: PendingAttachment | null;
    afterPhoto?: PendingAttachment | null;
    authorUid: string;
    authorName: string;
    authorRole: 'admin' | 'staff';
  }
) {
  const path = `properties/${propertyId}/tickets/${ticketId}`;
  const cleanComment = clampString(params.comment || '', FIELD_LIMITS.TICKET_COMMENT_MAX);
  const ticketRef = doc(db, 'properties', propertyId, 'tickets', ticketId);

  let uploadedBefore: AttachmentMeta | null = null;
  let uploadedAfter: AttachmentMeta | null = null;

  try {
    if (params.beforePhoto) {
      uploadedBefore = await uploadAttachmentToStorage(
        propertyId,
        'ticketEvidence',
        params.beforePhoto
      );
    }
    if (params.afterPhoto) {
      uploadedAfter = await uploadAttachmentToStorage(
        propertyId,
        'ticketEvidence',
        params.afterPhoto
      );
    }
  } catch (err) {
    if (uploadedBefore) await deleteAttachmentFromStorage(uploadedBefore);
    if (uploadedAfter) await deleteAttachmentFromStorage(uploadedAfter);
    throw err;
  }

  const ticketUpdates: Record<string, unknown> = {
    status: params.status,
  };
  if (params.priority) {
    ticketUpdates.priority = params.priority;
  }
  if (uploadedBefore) {
    ticketUpdates.beforePhoto = uploadedBefore;
  }
  if (uploadedAfter) {
    ticketUpdates.afterPhoto = uploadedAfter;
  }

  const hasPhoto = Boolean(uploadedBefore || uploadedAfter);

  try {
    if (cleanComment.length > 0 || hasPhoto) {
      const safeAuthorName = clampString(params.authorName, FIELD_LIMITS.NAME_MAX) || 'Administración';
      if (cleanComment.length > 0) {
        ticketUpdates.latestComment = cleanComment;
        ticketUpdates.latestCommentBy = safeAuthorName;
        ticketUpdates.latestCommentAt = serverTimestamp();
      }
      ticketUpdates.commentCount = increment(1);

      const fallbackBody =
        uploadedBefore && uploadedAfter
          ? 'Se subieron fotos de antes y después del trabajo.'
          : uploadedBefore
          ? 'Se subió foto previa al trabajo.'
          : 'Se subió foto posterior al trabajo.';

      const commentPayload: Record<string, unknown> = {
        body: cleanComment.length > 0 ? cleanComment : fallbackBody,
        status: params.status,
        authorUid: params.authorUid,
        authorName: safeAuthorName,
        authorRole: params.authorRole,
        createdAt: serverTimestamp(),
      };
      if (uploadedBefore) {
        commentPayload.beforePhoto = uploadedBefore;
      }
      if (uploadedAfter) {
        commentPayload.afterPhoto = uploadedAfter;
      }

      const commentRef = doc(
        collection(db, 'properties', propertyId, 'tickets', ticketId, 'comments')
      );
      const batch = writeBatch(db);
      batch.update(ticketRef, ticketUpdates);
      batch.set(commentRef, commentPayload);
      await batch.commit();
    } else {
      await updateDoc(ticketRef, ticketUpdates);
    }
    trackEvent('ticket_updated', {
      new_status: params.status,
      has_comment: cleanComment.length > 0,
      has_before_photo: Boolean(uploadedBefore),
      has_after_photo: Boolean(uploadedAfter),
    });
  } catch (err) {
    if (uploadedBefore) await deleteAttachmentFromStorage(uploadedBefore);
    if (uploadedAfter) await deleteAttachmentFromStorage(uploadedAfter);
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function fetchTicketComments(
  propertyId: string,
  ticketId: string
): Promise<TicketCommentDoc[]> {
  const path = `properties/${propertyId}/tickets/${ticketId}/comments`;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'properties', propertyId, 'tickets', ticketId, 'comments'),
        limit(50)
      )
    );
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as TicketCommentDoc));
    list.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
    return list;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// Community Requests & Polls (visible to all members of the property)
export async function createCommunityRequest(
  propertyId: string,
  data: {
    title: string;
    description: string;
    category: CommunityRequestCategory;
    unitNumber: string;
    createdBy: string;
    createdByName: string;
    attachment?: PendingAttachment | null;
    pollEnabled: boolean;
    pollQuestion?: string;
    pollOptions?: string[];
  }
) {
  const path = `properties/${propertyId}/requests`;
  const cleanTitle = clampString(data.title, FIELD_LIMITS.TICKET_TITLE_MAX);
  const cleanOptions = data.pollEnabled
    ? (data.pollOptions || [])
        .map((opt) => clampString(opt, FIELD_LIMITS.POLL_OPTION_MAX))
        .filter((opt) => opt.length > 0)
        .slice(0, FIELD_LIMITS.POLL_OPTIONS_MAX)
    : [];

  if (data.pollEnabled && cleanOptions.length < 2) {
    throw new Error('Ingresa al menos 2 opciones para habilitar la encuesta comunitaria.');
  }

  const cleanPollQuestion = data.pollEnabled
    ? clampString(data.pollQuestion || cleanTitle, FIELD_LIMITS.POLL_QUESTION_MAX) || cleanTitle
    : '';

  let uploadedAttachment: AttachmentMeta | null = null;
  if (data.attachment) {
    uploadedAttachment = await uploadAttachmentToStorage(propertyId, 'requests', data.attachment);
  }

  const payload: Record<string, unknown> = {
    title: cleanTitle,
    description: clampString(data.description, FIELD_LIMITS.TICKET_DESC_MAX),
    category: data.category,
    status: 'open' satisfies TicketStatus,
    unitNumber: clampString(data.unitNumber || 'Común', FIELD_LIMITS.UNIT_NUMBER_MAX),
    createdBy: data.createdBy,
    createdByName: clampString(data.createdByName, FIELD_LIMITS.NAME_MAX),
    pollEnabled: Boolean(data.pollEnabled),
    pollQuestion: cleanPollQuestion,
    pollOptions: cleanOptions,
    commentCount: 0,
    createdAt: serverTimestamp(),
  };
  if (uploadedAttachment) {
    payload.attachment = uploadedAttachment;
  }

  try {
    const refDoc = await addDoc(collection(db, 'properties', propertyId, 'requests'), payload);
    trackEvent('community_request_created', {
      category: data.category,
      poll_enabled: Boolean(data.pollEnabled),
      has_attachment: Boolean(uploadedAttachment),
    });
    return refDoc.id;
  } catch (err) {
    if (uploadedAttachment) {
      await deleteAttachmentFromStorage(uploadedAttachment);
    }
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateCommunityRequestStatus(
  propertyId: string,
  requestId: string,
  status: TicketStatus
) {
  const path = `properties/${propertyId}/requests/${requestId}`;
  try {
    await updateDoc(doc(db, 'properties', propertyId, 'requests', requestId), { status });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteCommunityRequest(
  propertyId: string,
  requestId: string,
  attachment?: AttachmentMeta | null
) {
  const path = `properties/${propertyId}/requests/${requestId}`;
  try {
    const commentsSnap = await getDocs(
      collection(db, 'properties', propertyId, 'requests', requestId, 'comments')
    );
    if (!commentsSnap.empty) {
      const cBatch = writeBatch(db);
      commentsSnap.docs.forEach((d) => cBatch.delete(d.ref));
      await cBatch.commit();
    }
    const votesSnap = await getDocs(
      collection(db, 'properties', propertyId, 'requests', requestId, 'votes')
    );
    if (!votesSnap.empty) {
      const vBatch = writeBatch(db);
      votesSnap.docs.forEach((d) => vBatch.delete(d.ref));
      await vBatch.commit();
    }
    await deleteDoc(doc(db, 'properties', propertyId, 'requests', requestId));
    if (attachment?.storagePath) {
      await deleteAttachmentFromStorage(attachment);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function addCommunityRequestComment(
  propertyId: string,
  requestId: string,
  params: {
    body: string;
    authorUid: string;
    authorName: string;
    authorRole: Role;
    authorUnit: string;
  }
) {
  const path = `properties/${propertyId}/requests/${requestId}/comments`;
  const cleanBody = clampString(params.body, FIELD_LIMITS.TICKET_COMMENT_MAX);
  if (!cleanBody) {
    throw new Error('Escribe un comentario antes de publicar.');
  }

  const reqRef = doc(db, 'properties', propertyId, 'requests', requestId);
  const commentRef = doc(collection(db, 'properties', propertyId, 'requests', requestId, 'comments'));

  const batch = writeBatch(db);
  batch.set(commentRef, {
    body: cleanBody,
    authorUid: params.authorUid,
    authorName: clampString(params.authorName, FIELD_LIMITS.NAME_MAX) || 'Miembro',
    authorRole: params.authorRole,
    authorUnit: clampString(params.authorUnit || '', FIELD_LIMITS.UNIT_NUMBER_MAX),
    createdAt: serverTimestamp(),
  });
  batch.update(reqRef, {
    commentCount: increment(1),
  });

  try {
    await batch.commit();
    trackEvent('community_comment_added', { user_role: params.authorRole });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteCommunityRequestComment(
  propertyId: string,
  requestId: string,
  commentId: string,
  currentCount: number
) {
  const path = `properties/${propertyId}/requests/${requestId}/comments/${commentId}`;
  const reqRef = doc(db, 'properties', propertyId, 'requests', requestId);
  const commentRef = doc(db, 'properties', propertyId, 'requests', requestId, 'comments', commentId);

  const batch = writeBatch(db);
  batch.delete(commentRef);
  batch.update(reqRef, {
    commentCount: Math.max(0, currentCount - 1),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function fetchCommunityRequestComments(
  propertyId: string,
  requestId: string
): Promise<CommunityCommentDoc[]> {
  const path = `properties/${propertyId}/requests/${requestId}/comments`;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'properties', propertyId, 'requests', requestId, 'comments'),
        limit(100)
      )
    );
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as CommunityCommentDoc));
    list.sort((a, b) => (a.createdAt?.toMillis() || 0) - (b.createdAt?.toMillis() || 0));
    return list;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function castPollVote(
  propertyId: string,
  requestId: string,
  params: {
    voterUid: string;
    voterName: string;
    optionIndex: number;
    isVoteChange?: boolean;
  }
) {
  const path = `properties/${propertyId}/requests/${requestId}/votes/${params.voterUid}`;
  try {
    await setDoc(
      doc(db, 'properties', propertyId, 'requests', requestId, 'votes', params.voterUid),
      {
        voterUid: params.voterUid,
        voterName: clampString(params.voterName, FIELD_LIMITS.NAME_MAX) || 'Miembro',
        optionIndex: Math.floor(params.optionIndex),
        votedAt: serverTimestamp(),
      }
    );
    trackEvent('poll_vote_cast', { is_vote_change: Boolean(params.isVoteChange) });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function fetchPollVotes(
  propertyId: string,
  requestId: string
): Promise<PollVoteDoc[]> {
  const path = `properties/${propertyId}/requests/${requestId}/votes`;
  try {
    const snap = await getDocs(
      query(collection(db, 'properties', propertyId, 'requests', requestId, 'votes'), limit(200))
    );
    return snap.docs.map((d) => ({ id: d.id, ...d.data() } as PollVoteDoc));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// Announcements
export async function createAnnouncement(
  propertyId: string,
  data: {
    title: string;
    body: string;
    pinned: boolean;
    authorName: string;
    attachment?: PendingAttachment | null;
  }
) {
  const path = `properties/${propertyId}/announcements`;
  let uploadedAttachment: AttachmentMeta | null = null;
  if (data.attachment) {
    uploadedAttachment = await uploadAttachmentToStorage(
      propertyId,
      'announcements',
      data.attachment
    );
  }

  const payload: Record<string, unknown> = {
    title: clampString(data.title, FIELD_LIMITS.ANNOUNCEMENT_TITLE_MAX),
    body: clampString(data.body, FIELD_LIMITS.ANNOUNCEMENT_BODY_MAX),
    pinned: Boolean(data.pinned),
    authorName: clampString(data.authorName, FIELD_LIMITS.NAME_MAX),
    createdAt: serverTimestamp(),
  };
  if (uploadedAttachment) {
    payload.attachment = uploadedAttachment;
  }

  try {
    await addDoc(collection(db, 'properties', propertyId, 'announcements'), payload);
    trackEvent('announcement_created', {
      pinned: Boolean(data.pinned),
      has_attachment: Boolean(uploadedAttachment),
    });
  } catch (err) {
    if (uploadedAttachment) {
      await deleteAttachmentFromStorage(uploadedAttachment);
    }
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function toggleAnnouncementPin(
  propertyId: string,
  announcementId: string,
  pinned: boolean
) {
  const path = `properties/${propertyId}/announcements/${announcementId}`;
  try {
    await updateDoc(doc(db, 'properties', propertyId, 'announcements', announcementId), { pinned });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteAnnouncement(
  propertyId: string,
  announcementId: string,
  attachment?: AttachmentMeta | null
) {
  const path = `properties/${propertyId}/announcements/${announcementId}`;
  try {
    await deleteDoc(doc(db, 'properties', propertyId, 'announcements', announcementId));
    if (attachment?.storagePath) {
      await deleteAttachmentFromStorage(attachment);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// HOA Dues Payments (Ingress) — subscribed per unit so both owner and tenant see unit cuotas
export function subscribeToPropertyPayments(
  propertyId: string,
  options: {
    isStaffOrAdmin: boolean;
    memberUid: string;
    memberUnit: string;
    role: Role | null;
    staffLimit?: number;
  },
  onData: (payments: PaymentDoc[]) => void
): () => void {
  const paymentsPath = `properties/${propertyId}/payments`;
  const paymentsCol = collection(db, 'properties', propertyId, 'payments');

  const sortPayments = (list: PaymentDoc[]) =>
    list.sort((a, b) => {
      const dateDiff = (b.dueDate || '').localeCompare(a.dueDate || '');
      if (dateDiff !== 0) return dateDiff;
      return (a.unitNumber || '').localeCompare(b.unitNumber || '', undefined, {
        numeric: true,
      });
    });

  if (options.isStaffOrAdmin) {
    return onSnapshot(
      query(paymentsCol, limit(options.staffLimit ?? 200)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as PaymentDoc));
        onData(sortPayments(list));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, paymentsPath)
    );
  }

  const trimmedUnit = (options.memberUnit || '').trim();
  const memberUid = options.memberUid;

  const queries: { q: ReturnType<typeof query>; primary: boolean }[] = [
    {
      q: query(paymentsCol, where('residentUid', '==', memberUid), limit(100)),
      primary: true,
    },
  ];

  if (trimmedUnit) {
    queries.push({
      q: query(paymentsCol, where('unitNumber', '==', trimmedUnit), limit(100)),
      primary: false,
    });
  }
  if (options.role === 'owner') {
    queries.push({
      q: query(paymentsCol, where('ownerUid', '==', memberUid), limit(100)),
      primary: false,
    });
  } else if (options.role === 'tenant') {
    queries.push({
      q: query(paymentsCol, where('tenantUid', '==', memberUid), limit(100)),
      primary: false,
    });
  }

  const buckets = new Map<number, PaymentDoc[]>();
  const settled = new Set<number>();

  const emitMerged = () => {
    if (settled.size < queries.length) return;
    const byId = new Map<string, PaymentDoc>();
    for (const docs of buckets.values()) {
      for (const item of docs) {
        byId.set(item.id, item);
      }
    }
    onData(sortPayments(Array.from(byId.values())));
  };

  const unsubs = queries.map(({ q, primary }, idx) =>
    onSnapshot(
      q,
      (snap) => {
        buckets.set(
          idx,
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PaymentDoc, 'id'>) }))
        );
        settled.add(idx);
        emitMerged();
      },
      (err) => {
        if (primary) {
          handleFirestoreError(err, OperationType.LIST, paymentsPath);
        } else {
          console.warn(
            'Unit payment listener rejected (ensure updated firestore.rules are deployed):',
            err
          );
          buckets.set(idx, []);
          settled.add(idx);
          emitMerged();
        }
      }
    )
  );

  return () => {
    unsubs.forEach((u) => u());
  };
}

export async function createPayment(
  propertyId: string,
  data: {
    unitNumber: string;
    residentUid: string;
    ownerUid?: string;
    tenantUid?: string;
    amount: number;
    dueDate: string;
    status: PaymentStatus;
  }
) {
  const path = `properties/${propertyId}/payments`;
  const safeDueDate = FIELD_LIMITS.ISO_DATE_PATTERN.test(data.dueDate)
    ? data.dueDate
    : new Date().toISOString().slice(0, 10);

  const safeResidentUid = data.residentUid.trim();
  const safeOwnerUid = (data.ownerUid || '').trim();
  const safeTenantUid = (data.tenantUid || '').trim();

  if (!FIELD_LIMITS.ID_PATTERN.test(safeResidentUid)) {
    throw new Error('La unidad seleccionada debe tener al menos un miembro vinculado.');
  }
  if (safeOwnerUid && !FIELD_LIMITS.ID_PATTERN.test(safeOwnerUid)) {
    throw new Error('El identificador del dueño no es válido.');
  }
  if (safeTenantUid && !FIELD_LIMITS.ID_PATTERN.test(safeTenantUid)) {
    throw new Error('El identificador del inquilino no es válido.');
  }

  try {
    const refDoc = await addDoc(collection(db, 'properties', propertyId, 'payments'), {
      unitNumber: clampString(data.unitNumber, FIELD_LIMITS.UNIT_NUMBER_MAX),
      residentUid: safeResidentUid,
      ownerUid: safeOwnerUid,
      tenantUid: safeTenantUid,
      amount: Math.max(0, Math.min(1000000, Number(data.amount) || 0)),
      dueDate: safeDueDate,
      status: data.status,
      paidAt: data.status === 'paid' ? serverTimestamp() : null,
    });
    trackEvent('payment_created', { initial_status: data.status });
    return refDoc.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updatePaymentStatus(
  propertyId: string,
  paymentId: string,
  status: PaymentStatus
) {
  const path = `properties/${propertyId}/payments/${paymentId}`;
  try {
    await updateDoc(doc(db, 'properties', propertyId, 'payments', paymentId), {
      status,
      paidAt: status === 'paid' ? serverTimestamp() : null,
    });
    trackEvent('payment_status_updated', { new_status: status });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function submitPaymentReceipt(
  propertyId: string,
  paymentId: string,
  params: {
    residentUid: string;
    submittedByName: string;
    receiptFile: PendingAttachment;
    receiptNote?: string;
    previousReceipt?: AttachmentMeta | null;
  }
) {
  const path = `properties/${propertyId}/payments/${paymentId}`;
  const uploadedReceipt = await uploadPaymentReceiptToStorage(
    propertyId,
    params.residentUid,
    params.receiptFile
  );

  try {
    await updateDoc(doc(db, 'properties', propertyId, 'payments', paymentId), {
      status: 'in_review' satisfies PaymentStatus,
      paidAt: null,
      receipt: uploadedReceipt,
      receiptNote: clampString(params.receiptNote || '', FIELD_LIMITS.PAYMENT_NOTE_MAX),
      receiptSubmittedAt: serverTimestamp(),
      receiptSubmittedByName: clampString(params.submittedByName, FIELD_LIMITS.NAME_MAX) || 'Residente',
      reviewNote: '',
    });
    trackEvent('payment_receipt_submitted', {
      has_note: Boolean((params.receiptNote || '').trim()),
      file_type: classifyAttachmentMime(uploadedReceipt.mimeType),
    });
  } catch (err) {
    await deleteAttachmentFromStorage(uploadedReceipt);
    handleFirestoreError(err, OperationType.UPDATE, path);
  }

  if (
    params.previousReceipt?.storagePath &&
    params.previousReceipt.storagePath !== uploadedReceipt.storagePath
  ) {
    await deleteAttachmentFromStorage(params.previousReceipt);
  }
}

export async function reviewPaymentReceipt(
  propertyId: string,
  paymentId: string,
  params: {
    decision: 'approve' | 'reject';
    rejectStatus?: 'pending' | 'overdue';
    reviewNote?: string;
    reviewerName: string;
  }
) {
  const path = `properties/${propertyId}/payments/${paymentId}`;
  const safeReviewer = clampString(params.reviewerName, FIELD_LIMITS.NAME_MAX) || 'Administración';

  const payload =
    params.decision === 'approve'
      ? {
          status: 'paid' satisfies PaymentStatus,
          paidAt: serverTimestamp(),
          reviewNote: '',
          reviewedByName: safeReviewer,
          reviewedAt: serverTimestamp(),
        }
      : {
          status: (params.rejectStatus || 'pending') satisfies PaymentStatus,
          paidAt: null,
          reviewNote: clampString(params.reviewNote || '', FIELD_LIMITS.PAYMENT_NOTE_MAX),
          reviewedByName: safeReviewer,
          reviewedAt: serverTimestamp(),
        };

  try {
    await updateDoc(doc(db, 'properties', propertyId, 'payments', paymentId), payload);
    trackEvent('payment_receipt_reviewed', { decision: params.decision });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// HOA Fund Expenses (Egress)
export async function createExpense(
  propertyId: string,
  data: {
    title: string;
    vendor: string;
    category: ExpenseCategory;
    amount: number;
    date: string;
    notes: string;
    recordedBy: string;
    recordedByName: string;
    attachment?: PendingAttachment | null;
  }
) {
  const path = `properties/${propertyId}/expenses`;
  const safeDate = FIELD_LIMITS.ISO_DATE_PATTERN.test(data.date)
    ? data.date
    : new Date().toISOString().slice(0, 10);

  let uploadedAttachment: AttachmentMeta | null = null;
  if (data.attachment) {
    uploadedAttachment = await uploadAttachmentToStorage(propertyId, 'expenses', data.attachment);
  }

  const payload: Record<string, unknown> = {
    title: clampString(data.title, FIELD_LIMITS.EXPENSE_TITLE_MAX),
    vendor: clampString(data.vendor, FIELD_LIMITS.EXPENSE_VENDOR_MAX),
    category: data.category,
    amount: Math.max(0, Math.min(1000000, Number(data.amount) || 0)),
    date: safeDate,
    notes: clampString(data.notes, FIELD_LIMITS.EXPENSE_NOTES_MAX),
    recordedBy: data.recordedBy,
    recordedByName: clampString(data.recordedByName, FIELD_LIMITS.NAME_MAX),
    createdAt: serverTimestamp(),
  };
  if (uploadedAttachment) {
    payload.attachment = uploadedAttachment;
  }

  try {
    await addDoc(collection(db, 'properties', propertyId, 'expenses'), payload);
  } catch (err) {
    if (uploadedAttachment) {
      await deleteAttachmentFromStorage(uploadedAttachment);
    }
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteExpense(
  propertyId: string,
  expenseId: string,
  attachment?: AttachmentMeta | null
) {
  const path = `properties/${propertyId}/expenses/${expenseId}`;
  try {
    await deleteDoc(doc(db, 'properties', propertyId, 'expenses', expenseId));
    if (attachment?.storagePath) {
      await deleteAttachmentFromStorage(attachment);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// Monthly Financial Reports (Income & Expenses, community-visible once published)
function sanitizeIngressItems(items: FinancialIngressItem[]): FinancialIngressItem[] {
  return items
    .filter((item) => item.description.trim().length > 0 && Number(item.amount) >= 0)
    .slice(0, FIELD_LIMITS.REPORT_ITEMS_MAX)
    .map((item, idx) => ({
      id: (item.id || `in_${idx + 1}`).slice(0, 64),
      description: clampString(item.description, 160),
      category: clampString(item.category || 'HOA Dues', 80),
      amount: Math.max(0, Math.min(10000000, Number(item.amount) || 0)),
    }));
}

function sanitizeEgressItems(items: FinancialEgressItem[]): FinancialEgressItem[] {
  return items
    .filter((item) => item.description.trim().length > 0 && Number(item.amount) >= 0)
    .slice(0, FIELD_LIMITS.REPORT_ITEMS_MAX)
    .map((item, idx) => ({
      id: (item.id || `out_${idx + 1}`).slice(0, 64),
      description: clampString(item.description, 160),
      category: clampString(item.category || 'Maintenance & Repairs', 80),
      vendor: clampString(item.vendor || '', 120),
      amount: Math.max(0, Math.min(10000000, Number(item.amount) || 0)),
    }));
}

function clampSignedBalance(value: number | undefined, limitAbs = 10000000): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  const rounded = Math.round(num * 100) / 100;
  return Math.max(-limitAbs, Math.min(limitAbs, rounded));
}

export async function createFinancialReport(
  propertyId: string,
  data: {
    month: string;
    title: string;
    summary: string;
    status: FinancialReportStatus;
    openingBalance?: number;
    ingressItems: FinancialIngressItem[];
    egressItems: FinancialEgressItem[];
    attachment?: PendingAttachment | null;
    createdBy: string;
    createdByName: string;
  }
): Promise<string> {
  const path = `properties/${propertyId}/financialReports`;
  const safeMonth = FIELD_LIMITS.ISO_MONTH_PATTERN.test(data.month)
    ? data.month
    : new Date().toISOString().slice(0, 7);
  const safeTitle = clampString(data.title, FIELD_LIMITS.REPORT_TITLE_MAX);
  if (!safeTitle) {
    throw new Error('Ingresa un título para el reporte mensual.');
  }

  const cleanIngress = sanitizeIngressItems(data.ingressItems);
  const cleanEgress = sanitizeEgressItems(data.egressItems);
  const openingBalance = clampSignedBalance(data.openingBalance, 10000000);
  const totalIngress = Math.min(
    10000000,
    Math.round(cleanIngress.reduce((sum, item) => sum + item.amount, 0) * 100) / 100
  );
  const totalEgress = Math.min(
    10000000,
    Math.round(cleanEgress.reduce((sum, item) => sum + item.amount, 0) * 100) / 100
  );
  const closingBalance = clampSignedBalance(
    openingBalance + totalIngress - totalEgress,
    20000000
  );

  let uploadedAttachment: AttachmentMeta | null = null;
  if (data.attachment) {
    uploadedAttachment = await uploadAttachmentToStorage(
      propertyId,
      'financialReports',
      data.attachment
    );
  }

  const safeAuthor = clampString(data.createdByName, FIELD_LIMITS.NAME_MAX) || 'Administración';
  const isPublishing = data.status === 'published';

  const payload: Record<string, unknown> = {
    month: safeMonth,
    title: safeTitle,
    summary: clampString(data.summary || '', FIELD_LIMITS.REPORT_SUMMARY_MAX),
    status: data.status,
    ingressItems: cleanIngress,
    egressItems: cleanEgress,
    openingBalance,
    totalIngress,
    totalEgress,
    closingBalance,
    createdBy: data.createdBy,
    createdByName: safeAuthor,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    publishedAt: isPublishing ? serverTimestamp() : null,
    publishedByName: isPublishing ? safeAuthor : '',
  };
  if (uploadedAttachment) {
    payload.attachment = uploadedAttachment;
  }

  try {
    const refDoc = await addDoc(
      collection(db, 'properties', propertyId, 'financialReports'),
      payload
    );
    trackEvent('financial_report_created', {
      status: data.status,
      ingress_count: cleanIngress.length,
      egress_count: cleanEgress.length,
      has_attachment: Boolean(uploadedAttachment),
    });
    if (isPublishing) {
      trackEvent('financial_report_published', {
        has_attachment: Boolean(uploadedAttachment),
      });
    }
    return refDoc.id;
  } catch (err) {
    if (uploadedAttachment) {
      await deleteAttachmentFromStorage(uploadedAttachment);
    }
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateFinancialReport(
  propertyId: string,
  reportId: string,
  data: {
    month: string;
    title: string;
    summary: string;
    status: FinancialReportStatus;
    openingBalance?: number;
    ingressItems: FinancialIngressItem[];
    egressItems: FinancialEgressItem[];
    attachment?: PendingAttachment | null;
    removeAttachment?: boolean;
    existingAttachment?: AttachmentMeta | null;
    wasAlreadyPublished?: boolean;
    existingPublishedAt?: unknown;
    existingPublishedByName?: string;
    editorName: string;
  }
) {
  const path = `properties/${propertyId}/financialReports/${reportId}`;
  const safeMonth = FIELD_LIMITS.ISO_MONTH_PATTERN.test(data.month)
    ? data.month
    : new Date().toISOString().slice(0, 7);
  const safeTitle = clampString(data.title, FIELD_LIMITS.REPORT_TITLE_MAX);
  if (!safeTitle) {
    throw new Error('Ingresa un título para el reporte mensual.');
  }

  const cleanIngress = sanitizeIngressItems(data.ingressItems);
  const cleanEgress = sanitizeEgressItems(data.egressItems);
  const openingBalance = clampSignedBalance(data.openingBalance, 10000000);
  const totalIngress = Math.min(
    10000000,
    Math.round(cleanIngress.reduce((sum, item) => sum + item.amount, 0) * 100) / 100
  );
  const totalEgress = Math.min(
    10000000,
    Math.round(cleanEgress.reduce((sum, item) => sum + item.amount, 0) * 100) / 100
  );
  const closingBalance = clampSignedBalance(
    openingBalance + totalIngress - totalEgress,
    20000000
  );

  let uploadedAttachment: AttachmentMeta | null = null;
  if (data.attachment) {
    uploadedAttachment = await uploadAttachmentToStorage(
      propertyId,
      'financialReports',
      data.attachment
    );
  }

  const safeEditor = clampString(data.editorName, FIELD_LIMITS.NAME_MAX) || 'Administración';
  const payload: Record<string, unknown> = {
    month: safeMonth,
    title: safeTitle,
    summary: clampString(data.summary || '', FIELD_LIMITS.REPORT_SUMMARY_MAX),
    status: data.status,
    ingressItems: cleanIngress,
    egressItems: cleanEgress,
    openingBalance,
    totalIngress,
    totalEgress,
    closingBalance,
    updatedAt: serverTimestamp(),
    publishedAt:
      data.status === 'published'
        ? data.wasAlreadyPublished && data.existingPublishedAt
          ? data.existingPublishedAt
          : serverTimestamp()
        : null,
    publishedByName:
      data.status === 'published'
        ? data.wasAlreadyPublished && data.existingPublishedByName
          ? data.existingPublishedByName
          : safeEditor
        : '',
  };

  if (uploadedAttachment) {
    payload.attachment = uploadedAttachment;
  } else if (data.removeAttachment) {
    payload.attachment = null;
  }

  try {
    await updateDoc(doc(db, 'properties', propertyId, 'financialReports', reportId), payload);
  } catch (err) {
    if (uploadedAttachment) {
      await deleteAttachmentFromStorage(uploadedAttachment);
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }

  if (
    data.existingAttachment?.storagePath &&
    (uploadedAttachment || data.removeAttachment) &&
    data.existingAttachment.storagePath !== uploadedAttachment?.storagePath
  ) {
    await deleteAttachmentFromStorage(data.existingAttachment);
  }
}

export async function publishFinancialReport(
  propertyId: string,
  reportId: string,
  publisherName: string,
  hasAttachment = false
) {
  const path = `properties/${propertyId}/financialReports/${reportId}`;
  try {
    await updateDoc(doc(db, 'properties', propertyId, 'financialReports', reportId), {
      status: 'published' satisfies FinancialReportStatus,
      publishedAt: serverTimestamp(),
      publishedByName: clampString(publisherName, FIELD_LIMITS.NAME_MAX) || 'Administración',
      updatedAt: serverTimestamp(),
    });
    trackEvent('financial_report_published', { has_attachment: hasAttachment });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function unpublishFinancialReport(propertyId: string, reportId: string) {
  const path = `properties/${propertyId}/financialReports/${reportId}`;
  try {
    await updateDoc(doc(db, 'properties', propertyId, 'financialReports', reportId), {
      status: 'draft' satisfies FinancialReportStatus,
      publishedAt: null,
      publishedByName: '',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteFinancialReport(
  propertyId: string,
  reportId: string,
  attachment?: AttachmentMeta | null
) {
  const path = `properties/${propertyId}/financialReports/${reportId}`;
  try {
    await deleteDoc(doc(db, 'properties', propertyId, 'financialReports', reportId));
    if (attachment?.storagePath) {
      await deleteAttachmentFromStorage(attachment);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// Members & Invitations
export async function createPropertyInvite(params: {
  propertyId: string;
  propertyName: string;
  email: string;
  role: Role;
  unitNumber: string;
  invitedBy: string;
  invitedByName: string;
}) {
  const path = 'propertyInvites';
  const cleanEmail = clampString(params.email.toLowerCase(), FIELD_LIMITS.EMAIL_MAX);
  if (!cleanEmail.includes('@')) {
    throw new Error('Ingresa una dirección de correo electrónico válida.');
  }
  try {
    await addDoc(collection(db, 'propertyInvites'), {
      propertyId: params.propertyId,
      propertyName: clampString(params.propertyName, FIELD_LIMITS.NAME_MAX),
      email: cleanEmail,
      role: params.role,
      unitNumber: clampString(params.unitNumber, FIELD_LIMITS.UNIT_NUMBER_MAX),
      invitedBy: params.invitedBy,
      invitedByName: clampString(params.invitedByName, FIELD_LIMITS.NAME_MAX),
      status: 'pending',
      createdAt: serverTimestamp(),
    });
    trackEvent('member_invited', { invited_role: params.role });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function revokePropertyInvite(inviteId: string) {
  const path = `propertyInvites/${inviteId}`;
  try {
    await deleteDoc(doc(db, 'propertyInvites', inviteId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function updateMemberRoleAndUnit(
  propertyId: string,
  memberUid: string,
  updates: { role: Role; unitNumber: string }
) {
  const path = `properties/${propertyId}/members/${memberUid}`;
  try {
    await updateDoc(doc(db, 'properties', propertyId, 'members', memberUid), {
      role: updates.role,
      unitNumber: clampString(updates.unitNumber, FIELD_LIMITS.UNIT_NUMBER_MAX),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function removeMember(propertyId: string, memberUid: string) {
  const path = `properties/${propertyId}/members/${memberUid}`;
  try {
    await deleteDoc(doc(db, 'properties', propertyId, 'members', memberUid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
