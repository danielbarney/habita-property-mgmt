import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { ChevronRight, Mail, Phone, Trash2, UserPlus, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { formatRole, MEMBER_STATUS_LABEL } from '../lib/esLabels';
import { toFriendlyAppError } from '../lib/friendlyErrors';
import { useProperty } from '../contexts/PropertyContext';
import {
  createPropertyInvite,
  removeMember,
  revokePropertyInvite,
  updateMemberRoleAndUnit,
} from '../services/propertyService';
import { FIELD_LIMITS, MemberDoc, PropertyInviteDoc, Role, UnitDoc } from '../types/models';
import { DetailPanelShell } from '../components/DetailPanelShell';
import { RoleGuard } from '../components/RoleGuard';

export const MembersPage: React.FC = () => {
  const { propertyId, property, member, isAdmin } = useProperty();
  const [members, setMembers] = useState<MemberDoc[]>([]);
  const [units, setUnits] = useState<UnitDoc[]>([]);
  const [invites, setInvites] = useState<PropertyInviteDoc[]>([]);

  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('tenant');
  const [error, setError] = useState<string | null>(null);
  const [tableError, setTableError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [mobileMemberUid, setMobileMemberUid] = useState<string | null>(null);

  useEffect(() => {
    if (!propertyId) return;
    const membersPath = `properties/${propertyId}/members`;
    const unsubMembers = onSnapshot(
      query(collection(db, 'properties', propertyId, 'members'), limit(100)),
      (snap) => {
        const list = snap.docs.map(
          (d) => ({ name: '', email: '', unitNumber: '', uid: d.id, ...d.data() } as MemberDoc)
        );
        setMembers(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, membersPath)
    );

    const unitsPath = `properties/${propertyId}/units`;
    const unsubUnits = onSnapshot(
      query(collection(db, 'properties', propertyId, 'units'), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({ unitNumber: '', id: d.id, ...d.data() } as UnitDoc));
        list.sort((a, b) =>
          (a.unitNumber || '').localeCompare(b.unitNumber || '', undefined, { numeric: true })
        );
        setUnits(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, unitsPath)
    );

    let unsubInvites = () => {};
    if (isAdmin) {
      unsubInvites = onSnapshot(
        query(collection(db, 'propertyInvites'), where('propertyId', '==', propertyId), limit(50)),
        (snap) => {
          const list = snap.docs
            .map((d) => ({ email: '', id: d.id, ...d.data() } as PropertyInviteDoc))
            .filter((inv) => inv.status === 'pending');
          setInvites(list);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'propertyInvites')
      );
    }

    return () => {
      unsubMembers();
      unsubUnits();
      unsubInvites();
    };
  }, [propertyId, isAdmin]);

  const getUnitsForMember = (m: MemberDoc): { unit: UnitDoc; relation: 'owner' | 'tenant' }[] => {
    const matches: { unit: UnitDoc; relation: 'owner' | 'tenant' }[] = [];
    for (const u of units) {
      if (u.ownerUid === m.uid) {
        matches.push({ unit: u, relation: 'owner' });
      } else if (
        u.residentUid === m.uid ||
        (!u.residentUid && !u.ownerUid && m.unitNumber && u.unitNumber === m.unitNumber)
      ) {
        matches.push({ unit: u, relation: 'tenant' });
      }
    }
    return matches;
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!property || !member) return;
    setError(null);
    setNotice(null);

    const normalizedEmail = email.trim().toLowerCase();
    if (members.some((m) => (m.email || '').toLowerCase() === normalizedEmail)) {
      setError(`El correo ${normalizedEmail} ya pertenece a un miembro activo de esta propiedad.`);
      return;
    }
    if (invites.some((inv) => (inv.email || '').toLowerCase() === normalizedEmail)) {
      setError(`Ya existe una invitación pendiente para ${normalizedEmail}.`);
      return;
    }

    setSubmitting(true);
    try {
      await createPropertyInvite({
        propertyId,
        propertyName: property.name,
        email: normalizedEmail,
        role,
        unitNumber: '',
        invitedBy: member.uid,
        invitedByName: member.name,
      });
      setNotice(
        `Invitación enviada a ${normalizedEmail} como ${formatRole(
          role
        )}. Cuando inicie sesión y acepte, podrás asignarle o crearle una unidad en el Directorio.`
      );
      setEmail('');
    } catch (err: unknown) {
      setError(toFriendlyAppError(err, 'No se pudo enviar la invitación. Inténtalo de nuevo.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemoveMember = async (m: MemberDoc) => {
    setTableError(null);
    const assigned = getUnitsForMember(m);
    if (assigned.length > 0) {
      const unitLabels = assigned
        .map((item) => `Unidad ${item.unit.unitNumber}`)
        .join(', ');
      setTableError(
        `No se puede eliminar a ${m.name} mientras esté asignado a ${unitLabels}. Reasigna ${
          assigned.length === 1 ? 'esa unidad' : 'esas unidades'
        } en el Directorio primero.`
      );
      return;
    }

    try {
      await removeMember(propertyId, m.uid);
    } catch (err: unknown) {
      setTableError(toFriendlyAppError(err, 'No se pudo eliminar al miembro. Inténtalo de nuevo.'));
    }
  };

  return (
    <RoleGuard allowedRoles={['admin', 'staff']}>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Miembros y Roles</h1>
            <p className="text-sm text-slate-500 mt-1">
              Cada miembro corresponde a una cuenta registrada y se sincroniza directamente con las
              unidades asignadas.
            </p>
          </div>
          <Link
            to={`/p/${propertyId}/units`}
            className="text-xs font-medium hover:underline self-start sm:self-auto whitespace-nowrap"
            style={{ color: property?.accentColor }}
          >
            Gestionar asignación de unidades →
          </Link>
        </div>

        {isAdmin && (
          <form
            onSubmit={handleInviteSubmit}
            className="bg-white rounded-xl border border-slate-200 p-6 space-y-4"
          >
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <UserPlus className="h-4 w-4 text-slate-500" />
                <span>Invitar miembro por correo</span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                La invitación se vincula a la cuenta verificada del usuario cuando inicia sesión y
                la acepta.
              </p>
            </div>

            {error && (
              <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2 text-xs text-red-700">
                {error}
              </div>
            )}
            {notice && (
              <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs text-emerald-800">
                {notice}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Correo electrónico
                </label>
                <input
                  type="email"
                  required
                  maxLength={FIELD_LIMITS.EMAIL_MAX}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="residente@ejemplo.com"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Rol</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as Role)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="owner">Dueño</option>
                  <option value="tenant">Inquilino</option>
                  <option value="staff">Personal</option>
                  <option value="admin">Administrador</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-sm font-medium text-white rounded-lg disabled:opacity-50 cursor-pointer"
                style={{ backgroundColor: property?.accentColor }}
              >
                {submitting ? 'Enviando...' : 'Enviar invitación'}
              </button>
            </div>
          </form>
        )}

        {/* Pending Email Invites */}
        {isAdmin && invites.length > 0 && (
          <section className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
            <div className="px-5 py-3 text-xs font-semibold text-slate-600 bg-slate-50/70">
              Invitaciones pendientes ({invites.length})
            </div>
            {invites.map((inv) => (
              <div
                key={inv.id}
                className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-sm"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-slate-900 truncate">{inv.email}</div>
                  <div className="text-xs text-slate-500 mt-0.5 truncate">
                    {formatRole(inv.role)}
                    {inv.unitNumber ? ` · Unidad ${inv.unitNumber}` : ''} · Pendiente de aceptación
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => revokePropertyInvite(inv.id)}
                  className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-red-700 transition-colors shrink-0 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Revocar</span>
                </button>
              </div>
            ))}
          </section>
        )}

        {tableError && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 px-4 py-2.5 text-sm text-amber-900">
            {tableError}
          </div>
        )}

        {/* Active Members Table */}
        <div className="space-y-2">
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <table className="w-full table-fixed md:table-auto text-sm text-left">
              <thead className="bg-slate-50/80 border-b border-slate-200 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-3.5 sm:px-5 py-3">Miembro</th>
                  <th className="px-2.5 sm:px-5 py-3 w-28 md:w-auto text-right md:text-left">Rol</th>
                  <th className="hidden md:table-cell px-4 lg:px-5 py-3">
                    Unidad(es) asignada(s)
                  </th>
                  <th className="hidden lg:table-cell px-5 py-3">Estado</th>
                  {isAdmin && (
                    <th className="hidden md:table-cell px-4 lg:px-5 py-3 text-right">Eliminar</th>
                  )}
                  <th className="md:hidden pl-1 pr-3 py-3 w-8" aria-label="Ver detalle" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {members.map((m) => {
                  const isSelf = m.uid === member?.uid;
                  const assignedUnits = getUnitsForMember(m);
                  const hasStaleUnit = assignedUnits.length === 0 && Boolean(m.unitNumber);
                  const isMobileSelected = mobileMemberUid === m.uid;

                  return (
                    <tr
                      key={m.uid}
                      onClick={() => {
                        if (window.matchMedia('(max-width: 767px)').matches) {
                          setTableError(null);
                          setMobileMemberUid(m.uid);
                        }
                      }}
                      className={`cursor-pointer md:cursor-default transition-colors ${
                        isMobileSelected
                          ? 'bg-slate-100/90 md:bg-transparent'
                          : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <td className="px-3.5 sm:px-5 py-3.5">
                        <div className="font-medium text-slate-900 truncate">
                          {m.name} {isSelf && <span className="text-xs text-slate-400">(Tú)</span>}
                        </div>
                        <div className="text-xs text-slate-500 truncate">{m.email}</div>
                        <div className="md:hidden text-xs text-slate-500 mt-0.5 truncate">
                          {assignedUnits.length > 0
                            ? assignedUnits.map((i) => `Unidad ${i.unit.unitNumber}`).join(', ')
                            : hasStaleUnit
                            ? `Unidad ${m.unitNumber} sin crear`
                            : 'Sin unidad'}
                          {' · '}
                          <span
                            className={
                              m.status === 'active'
                                ? 'text-emerald-700 font-medium'
                                : 'text-amber-700 font-medium'
                            }
                          >
                            {MEMBER_STATUS_LABEL[m.status] || m.status}
                          </span>
                        </div>
                      </td>
                      <td className="px-2.5 sm:px-5 py-3.5 text-right md:text-left whitespace-nowrap">
                        <span className="md:hidden text-xs font-medium text-slate-800">
                          {formatRole(m.role)}
                        </span>
                        <div className="hidden md:block">
                          {isAdmin && !isSelf ? (
                            <select
                              aria-label={`Rol de ${m.name}`}
                              value={m.role}
                              onChange={(e) =>
                                updateMemberRoleAndUnit(propertyId, m.uid, {
                                  role: e.target.value as Role,
                                  unitNumber: assignedUnits[0]?.unit.unitNumber ?? '',
                                })
                              }
                              className="px-2.5 py-1 text-xs border border-slate-300 rounded-lg bg-white"
                            >
                              <option value="admin">Administrador</option>
                              <option value="staff">Personal</option>
                              <option value="owner">Dueño</option>
                              <option value="tenant">Inquilino</option>
                            </select>
                          ) : (
                            <span className="font-medium text-slate-800">{formatRole(m.role)}</span>
                          )}
                          <div className="lg:hidden mt-0.5">
                            <span
                              className={`text-[11px] font-medium ${
                                m.status === 'active' ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {MEMBER_STATUS_LABEL[m.status] || m.status}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="hidden md:table-cell px-4 lg:px-5 py-3.5 text-xs">
                        {assignedUnits.length > 0 ? (
                          <span className="text-slate-700 font-mono">
                            {assignedUnits
                              .map(
                                (item) =>
                                  `Unidad ${item.unit.unitNumber} (${
                                    item.relation === 'owner' ? 'Dueño' : 'Inquilino'
                                  })`
                              )
                              .join(', ')}
                          </span>
                        ) : hasStaleUnit ? (
                          isAdmin ? (
                            <Link
                              to={`/p/${propertyId}/units?newUnit=${encodeURIComponent(
                                m.unitNumber
                              )}&memberUid=${encodeURIComponent(m.uid)}`}
                              className="text-amber-700 hover:text-amber-900 font-medium underline underline-offset-2"
                            >
                              Unidad {m.unitNumber} no creada · Crear ahora
                            </Link>
                          ) : (
                            <span className="text-amber-700">
                              Unidad {m.unitNumber} sin registrar
                            </span>
                          )
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="hidden lg:table-cell px-5 py-3.5">
                        <span
                          className={`text-xs font-medium ${
                            m.status === 'active' ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {MEMBER_STATUS_LABEL[m.status] || m.status}
                        </span>
                      </td>
                      {isAdmin && (
                        <td className="hidden md:table-cell px-4 lg:px-5 py-3.5 text-right">
                          {!isSelf && (
                            <button
                              type="button"
                              onClick={() => handleRemoveMember(m)}
                              className="p-1 text-slate-400 hover:text-red-600 transition-colors cursor-pointer"
                              title="Revocar membresía de la propiedad"
                              aria-label={`Eliminar a ${m.name}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </td>
                      )}
                      <td className="md:hidden pl-1 pr-3 py-3.5 text-right text-slate-400">
                        <ChevronRight className="h-4 w-4 inline-block" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="md:hidden text-xs text-slate-500 px-1">
            Toca cualquier miembro para ver sus unidades asignadas o gestionar su rol.
          </p>
        </div>

        {/* Hoja inferior móvil: Detalle y gestión de miembro */}
        {(() => {
          const m = mobileMemberUid
            ? members.find((item) => item.uid === mobileMemberUid) ?? null
            : null;
          if (!m) return null;
          const isSelf = m.uid === member?.uid;
          const assignedUnits = getUnitsForMember(m);
          const hasStaleUnit = assignedUnits.length === 0 && Boolean(m.unitNumber);

          return (
            <DetailPanelShell
              mobileOnly
              selectedKey={m.uid}
              ariaLabel={`Detalle de ${m.name}`}
              title={`${m.name}${isSelf ? ' (Tú)' : ''}`}
              accentColor={property?.accentColor}
              canDelete={isAdmin && !isSelf}
              deleteLabel="Eliminar miembro"
              onDelete={async () => {
                const blockedByUnits = getUnitsForMember(m).length > 0;
                await handleRemoveMember(m);
                if (!blockedByUnits) {
                  setMobileMemberUid(null);
                }
              }}
              onClose={() => setMobileMemberUid(null)}
              metadata={
                <>
                  <span className="font-semibold text-slate-700">{formatRole(m.role)}</span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      m.status === 'active'
                        ? 'text-emerald-700 font-semibold'
                        : 'text-amber-700 font-semibold'
                    }
                  >
                    {MEMBER_STATUS_LABEL[m.status] || m.status}
                  </span>
                </>
              }
            >
              {tableError && (
                <div className="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
                  {tableError}
                </div>
              )}

              {/* Contacto */}
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5 space-y-2 text-xs text-slate-600">
                <div className="flex items-center gap-2 min-w-0">
                  <Mail className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  <span className="truncate">{m.email || 'Sin correo'}</span>
                </div>
                {m.phone && (
                  <div className="flex items-center gap-2 min-w-0">
                    <Phone className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    <span className="font-mono">{m.phone}</span>
                  </div>
                )}
              </div>

              {/* Rol */}
              <div className="space-y-1.5">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Rol en la propiedad
                </div>
                {isAdmin && !isSelf ? (
                  <select
                    aria-label={`Rol de ${m.name}`}
                    value={m.role}
                    onChange={(e) =>
                      updateMemberRoleAndUnit(propertyId, m.uid, {
                        role: e.target.value as Role,
                        unitNumber: assignedUnits[0]?.unit.unitNumber ?? '',
                      })
                    }
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-800"
                  >
                    <option value="admin">Administrador</option>
                    <option value="staff">Personal</option>
                    <option value="owner">Dueño</option>
                    <option value="tenant">Inquilino</option>
                  </select>
                ) : (
                  <div className="text-sm font-medium text-slate-900">{formatRole(m.role)}</div>
                )}
              </div>

              {/* Unidades asignadas */}
              <div className="pt-4 border-t border-slate-100 space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Unidad(es) asignada(s)
                </div>
                {assignedUnits.length > 0 ? (
                  <div className="space-y-1.5">
                    {assignedUnits.map((item) => (
                      <div
                        key={item.unit.id}
                        className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs flex items-center justify-between gap-2"
                      >
                        <span className="font-mono font-semibold text-slate-900">
                          Unidad {item.unit.unitNumber}
                        </span>
                        <span className="text-slate-500">
                          {item.relation === 'owner' ? 'Dueño' : 'Inquilino'}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : hasStaleUnit ? (
                  isAdmin ? (
                    <Link
                      to={`/p/${propertyId}/units?newUnit=${encodeURIComponent(
                        m.unitNumber
                      )}&memberUid=${encodeURIComponent(m.uid)}`}
                      onClick={() => setMobileMemberUid(null)}
                      className="inline-flex items-center text-xs text-amber-700 hover:text-amber-900 font-medium underline underline-offset-2"
                    >
                      Unidad {m.unitNumber} no creada · Crear ahora
                    </Link>
                  ) : (
                    <span className="text-xs text-amber-700">
                      Unidad {m.unitNumber} sin registrar
                    </span>
                  )
                ) : (
                  <p className="text-xs text-slate-500">Sin unidades asignadas.</p>
                )}
              </div>
            </DetailPanelShell>
          );
        })()}
      </div>
    </RoleGuard>
  );
};
