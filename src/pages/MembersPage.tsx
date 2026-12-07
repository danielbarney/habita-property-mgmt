import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { Trash2, UserPlus, X } from 'lucide-react';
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
                className="px-5 py-3.5 flex items-center justify-between gap-4 text-sm"
              >
                <div>
                  <div className="font-medium text-slate-900">{inv.email}</div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {formatRole(inv.role)}
                    {inv.unitNumber ? ` · Unidad ${inv.unitNumber}` : ''} · Pendiente de aceptación
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => revokePropertyInvite(inv.id)}
                  className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-red-700 transition-colors cursor-pointer"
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
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50/80 border-b border-slate-200 text-xs font-medium text-slate-500">
              <tr>
                <th className="px-5 py-3">Miembro</th>
                <th className="px-5 py-3">Rol</th>
                <th className="px-5 py-3">Unidad(es) asignada(s)</th>
                <th className="px-5 py-3">Estado</th>
                {isAdmin && <th className="px-5 py-3 text-right">Eliminar</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {members.map((m) => {
                const isSelf = m.uid === member?.uid;
                const assignedUnits = getUnitsForMember(m);
                const hasStaleUnit = assignedUnits.length === 0 && Boolean(m.unitNumber);

                return (
                  <tr key={m.uid} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-5 py-3.5">
                      <div className="font-medium text-slate-900">
                        {m.name} {isSelf && <span className="text-xs text-slate-400">(Tú)</span>}
                      </div>
                      <div className="text-xs text-slate-500">{m.email}</div>
                    </td>
                    <td className="px-5 py-3.5">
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
                    </td>
                    <td className="px-5 py-3.5 text-xs">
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
                          <span className="text-amber-700">Unidad {m.unitNumber} sin registrar</span>
                        )
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`text-xs font-medium ${
                          m.status === 'active' ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {MEMBER_STATUS_LABEL[m.status] || m.status}
                      </span>
                    </td>
                    {isAdmin && (
                      <td className="px-5 py-3.5 text-right">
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
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </RoleGuard>
  );
};
