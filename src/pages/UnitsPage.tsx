import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { Building, ChevronRight, Mail, Phone, Plus, Search, Trash2, UserPlus } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { formatRole } from '../lib/esLabels';
import { toFriendlyAppError } from '../lib/friendlyErrors';
import { useProperty } from '../contexts/PropertyContext';
import { createUnit, deleteUnit, updateUnitAssignments } from '../services/propertyService';
import { FIELD_LIMITS, MemberDoc, UnitDoc } from '../types/models';
import { DetailPanelShell } from '../components/DetailPanelShell';

export const UnitsPage: React.FC = () => {
  const { propertyId, property, member, role, isAdmin, isStaffOrAdmin } = useProperty();
  const isTenant = role === 'tenant';
  const [searchParams, setSearchParams] = useSearchParams();
  const [units, setUnits] = useState<UnitDoc[]>([]);
  const [members, setMembers] = useState<MemberDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [unitNumber, setUnitNumber] = useState('');
  const [floor, setFloor] = useState(1);
  const [selectedOwnerUid, setSelectedOwnerUid] = useState('');
  const [selectedTenantUid, setSelectedTenantUid] = useState('');
  const [monthlyHoaDues, setMonthlyHoaDues] = useState(420);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [updatingUnitId, setUpdatingUnitId] = useState<string | null>(null);
  const [mobileUnitId, setMobileUnitId] = useState<string | null>(null);

  const memberUid = member?.uid ?? '';
  const memberUnit = member?.unitNumber ?? '';

  useEffect(() => {
    if (!propertyId || !memberUid) return;
    setLoading(true);

    const unitsPath = `properties/${propertyId}/units`;
    const unitsQuery = isStaffOrAdmin
      ? query(collection(db, 'properties', propertyId, 'units'), limit(100))
      : role === 'owner'
      ? query(
          collection(db, 'properties', propertyId, 'units'),
          where('ownerUid', '==', memberUid),
          limit(50)
        )
      : memberUnit
      ? query(
          collection(db, 'properties', propertyId, 'units'),
          where('unitNumber', '==', memberUnit),
          limit(10)
        )
      : query(
          collection(db, 'properties', propertyId, 'units'),
          where('residentUid', '==', memberUid),
          limit(10)
        );

    const unsubUnits = onSnapshot(
      unitsQuery,
      (snap) => {
        const list = snap.docs.map((d) => ({ unitNumber: '', id: d.id, ...d.data() } as UnitDoc));
        list.sort((a, b) =>
          (a.unitNumber || '').localeCompare(b.unitNumber || '', undefined, { numeric: true })
        );
        setUnits(list);
        setLoading(false);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, unitsPath)
    );

    let unsubMembers = () => {};
    if (isStaffOrAdmin) {
      const membersPath = `properties/${propertyId}/members`;
      unsubMembers = onSnapshot(
        query(collection(db, 'properties', propertyId, 'members'), limit(100)),
        (snap) => {
          const list = snap.docs.map(
            (d) => ({ name: '', email: '', unitNumber: '', uid: d.id, ...d.data() } as MemberDoc)
          );
          list.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
          setMembers(list);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, membersPath)
      );
    }

    return () => {
      unsubUnits();
      unsubMembers();
    };
  }, [propertyId, memberUid, memberUnit, role, isStaffOrAdmin]);

  // Owners group (dedicated 'owner' role first, plus admin/staff who may also own a unit)
  const ownerRoleMembers = useMemo(
    () => members.filter((m) => m.role === 'owner'),
    [members]
  );
  const managementMembers = useMemo(
    () => members.filter((m) => m.role === 'admin' || m.role === 'staff'),
    [members]
  );
  const eligibleOwnerMembers = useMemo(
    () => [...ownerRoleMembers, ...managementMembers],
    [ownerRoleMembers, managementMembers]
  );
  const tenantRoleMembers = useMemo(
    () => members.filter((m) => m.role === 'tenant'),
    [members]
  );

  useEffect(() => {
    if (!isAdmin) return;
    const prefillUnit = searchParams.get('newUnit');
    const prefillMember = searchParams.get('memberUid');
    if (prefillUnit || prefillMember) {
      if (prefillUnit) setUnitNumber(prefillUnit);
      if (prefillMember) {
        const matched = members.find((m) => m.uid === prefillMember);
        if (matched?.role === 'tenant') {
          setSelectedTenantUid(prefillMember);
        } else {
          setSelectedOwnerUid(prefillMember);
        }
      }
      setShowForm(true);
      setSearchParams({}, { replace: true });
    }
  }, [isAdmin, searchParams, setSearchParams, members]);

  useEffect(() => {
    if (!selectedOwnerUid && eligibleOwnerMembers.length > 0) {
      const unassignedOwner =
        ownerRoleMembers.find((m) => !units.some((u) => u.ownerUid === m.uid)) ||
        ownerRoleMembers[0] ||
        eligibleOwnerMembers[0];
      setSelectedOwnerUid(unassignedOwner.uid);
    }
  }, [eligibleOwnerMembers, ownerRoleMembers, units, selectedOwnerUid]);

  const isMemberLinkedElsewhere = (uid: string, excludeUnitId: string): boolean => {
    if (!uid) return false;
    return units.some(
      (other) =>
        other.id !== excludeUnitId && (other.ownerUid === uid || other.residentUid === uid)
    );
  };

  const resolveOwnerMember = (unit: UnitDoc): MemberDoc | undefined => {
    if (unit.ownerUid) {
      const byUid = members.find((m) => m.uid === unit.ownerUid);
      if (byUid) return byUid;
    }
    if (unit.ownerEmail) {
      const targetEmail = unit.ownerEmail.toLowerCase();
      const byEmail = members.find((m) => (m.email || '').toLowerCase() === targetEmail);
      if (byEmail) return byEmail;
    }
    return undefined;
  };

  const resolveTenantMember = (unit: UnitDoc): MemberDoc | undefined => {
    if (unit.residentUid) {
      const byUid = members.find((m) => m.uid === unit.residentUid);
      if (byUid) return byUid;
    }
    if (unit.residentEmail) {
      const targetEmail = unit.residentEmail.toLowerCase();
      const byEmail = members.find((m) => (m.email || '').toLowerCase() === targetEmail);
      if (byEmail) return byEmail;
    }
    return undefined;
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setFormError(null);
    const chosenOwner = eligibleOwnerMembers.find((m) => m.uid === selectedOwnerUid);
    if (!chosenOwner) {
      setFormError(
        'Cada unidad debe tener un dueño asignado. Invita primero un miembro con rol Dueño en Miembros.'
      );
      return;
    }

    const chosenTenant = selectedTenantUid
      ? members.find((m) => m.uid === selectedTenantUid) || null
      : null;

    if (chosenTenant && chosenTenant.uid === chosenOwner.uid) {
      setFormError('El dueño y el inquilino de una unidad deben ser personas distintas.');
      return;
    }

    setSubmitting(true);
    try {
      await createUnit(propertyId, {
        unitNumber,
        floor: Number(floor),
        owner: {
          uid: chosenOwner.uid,
          name: chosenOwner.name,
          email: chosenOwner.email,
          phone: chosenOwner.phone || '',
        },
        tenant: chosenTenant
          ? {
              uid: chosenTenant.uid,
              name: chosenTenant.name,
              email: chosenTenant.email,
              phone: chosenTenant.phone || '',
            }
          : null,
        monthlyHoaDues: Number(monthlyHoaDues),
      });
      setUnitNumber('');
      setSelectedTenantUid('');
      setShowForm(false);
    } catch (err: unknown) {
      setFormError(toFriendlyAppError(err, 'No se pudo guardar la unidad. Inténtalo de nuevo.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleReassignOwner = async (unit: UnitDoc, nextOwnerUid: string) => {
    if (!isAdmin) return;
    const nextOwner = eligibleOwnerMembers.find((m) => m.uid === nextOwnerUid);
    if (!nextOwner) return;

    setActionError(null);
    setUpdatingUnitId(unit.id);
    try {
      const existingTenantMember = resolveTenantMember(unit);
      const keptTenant =
        existingTenantMember && existingTenantMember.uid !== nextOwner.uid
          ? {
              uid: existingTenantMember.uid,
              name: existingTenantMember.name,
              email: existingTenantMember.email,
              phone: existingTenantMember.phone || unit.residentPhone || '',
            }
          : null;

      const clearMemberUids: string[] = [];
      const prevOwnerUid = unit.ownerUid || '';
      if (
        prevOwnerUid &&
        prevOwnerUid !== nextOwner.uid &&
        members.some((m) => m.uid === prevOwnerUid) &&
        !isMemberLinkedElsewhere(prevOwnerUid, unit.id)
      ) {
        clearMemberUids.push(prevOwnerUid);
      }

      await updateUnitAssignments(propertyId, {
        unitId: unit.id,
        unitNumber: unit.unitNumber,
        floor: unit.floor,
        monthlyHoaDues: unit.monthlyHoaDues ?? unit.monthlyRent ?? 0,
        owner: {
          uid: nextOwner.uid,
          name: nextOwner.name,
          email: nextOwner.email,
          phone: nextOwner.phone || '',
        },
        tenant: keptTenant,
        clearMemberUids,
      });
    } catch (err: unknown) {
      setActionError(
        toFriendlyAppError(err, 'No se pudo actualizar el dueño asignado a la unidad.')
      );
    } finally {
      setUpdatingUnitId(null);
    }
  };

  const handleReassignTenant = async (unit: UnitDoc, nextTenantUid: string) => {
    if (!isAdmin) return;
    const currentOwnerMember = resolveOwnerMember(unit);
    if (!currentOwnerMember) {
      setActionError(
        `Primero vincula un dueño registrado a la Unidad ${unit.unitNumber} antes de asignar o cambiar su inquilino.`
      );
      return;
    }

    const nextTenant = nextTenantUid
      ? members.find((m) => m.uid === nextTenantUid) || null
      : null;

    if (nextTenant && nextTenant.uid === currentOwnerMember.uid) {
      setActionError('El dueño y el inquilino de una unidad deben ser miembros distintos.');
      return;
    }

    setActionError(null);
    setUpdatingUnitId(unit.id);
    try {
      const clearMemberUids: string[] = [];
      const prevTenantUid = unit.residentUid || '';
      if (
        prevTenantUid &&
        prevTenantUid !== (nextTenant?.uid || '') &&
        members.some((m) => m.uid === prevTenantUid) &&
        !isMemberLinkedElsewhere(prevTenantUid, unit.id)
      ) {
        clearMemberUids.push(prevTenantUid);
      }

      await updateUnitAssignments(propertyId, {
        unitId: unit.id,
        unitNumber: unit.unitNumber,
        floor: unit.floor,
        monthlyHoaDues: unit.monthlyHoaDues ?? unit.monthlyRent ?? 0,
        owner: {
          uid: currentOwnerMember.uid,
          name: currentOwnerMember.name,
          email: currentOwnerMember.email,
          phone: currentOwnerMember.phone || unit.ownerPhone || '',
        },
        tenant: nextTenant
          ? {
              uid: nextTenant.uid,
              name: nextTenant.name,
              email: nextTenant.email,
              phone: nextTenant.phone || '',
            }
          : null,
        clearMemberUids,
      });
    } catch (err: unknown) {
      setActionError(
        toFriendlyAppError(err, 'No se pudo actualizar el inquilino asignado a la unidad.')
      );
    } finally {
      setUpdatingUnitId(null);
    }
  };

  const handleDeleteUnit = async (unit: UnitDoc) => {
    if (!isAdmin) return;
    setActionError(null);
    try {
      const clearMemberUids: string[] = [];
      if (
        unit.ownerUid &&
        members.some((m) => m.uid === unit.ownerUid) &&
        !isMemberLinkedElsewhere(unit.ownerUid, unit.id)
      ) {
        clearMemberUids.push(unit.ownerUid);
      }
      if (
        unit.residentUid &&
        members.some((m) => m.uid === unit.residentUid) &&
        !isMemberLinkedElsewhere(unit.residentUid, unit.id)
      ) {
        clearMemberUids.push(unit.residentUid);
      }
      await deleteUnit(propertyId, unit.id, { clearMemberUids });
    } catch (err: unknown) {
      setActionError(toFriendlyAppError(err, 'No se pudo eliminar la unidad. Inténtalo de nuevo.'));
    }
  };

  const filteredUnits = units.filter((u) => {
    if (!searchQuery.trim()) return true;
    const term = searchQuery.toLowerCase();
    const syncedOwner = resolveOwnerMember(u);
    const syncedTenant = resolveTenantMember(u);
    return (
      (u.unitNumber || '').toLowerCase().includes(term) ||
      (syncedOwner?.name || u.ownerName || '').toLowerCase().includes(term) ||
      (syncedOwner?.email || u.ownerEmail || '').toLowerCase().includes(term) ||
      (syncedOwner?.phone || u.ownerPhone || '').toLowerCase().includes(term) ||
      (syncedTenant?.name || u.residentName || '').toLowerCase().includes(term) ||
      (syncedTenant?.email || u.residentEmail || '').toLowerCase().includes(term) ||
      (syncedTenant?.phone || u.residentPhone || '').toLowerCase().includes(term)
    );
  });

  const mobileSelectedUnit = useMemo(
    () => (mobileUnitId ? units.find((u) => u.id === mobileUnitId) ?? null : null),
    [units, mobileUnitId]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {isStaffOrAdmin ? 'Directorio de Unidades' : 'Mi Unidad'}
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {isAdmin
              ? 'Cada unidad debe tener un dueño asignado y puede tener hasta 1 inquilino vinculado.'
              : isStaffOrAdmin
              ? 'Consulta el directorio completo de unidades con los datos de contacto de cada dueño e inquilino.'
              : isTenant
              ? 'Registro de tu unidad y cuota mensual de mantenimiento.'
              : 'Registro de unidad, dueño, inquilino y cuota mensual de mantenimiento.'}
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={() => setShowForm((s) => !s)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-sm font-medium transition-opacity hover:opacity-90 self-start whitespace-nowrap cursor-pointer"
            style={{ backgroundColor: property?.accentColor }}
          >
            <Plus className="h-4 w-4" />
            <span>Agregar unidad</span>
          </button>
        )}
      </div>

      {actionError && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-2.5 text-sm text-red-700">
          {actionError}
        </div>
      )}

      {isAdmin && showForm && (
        <form
          onSubmit={handleCreate}
          className="bg-white rounded-xl border border-slate-200 p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4"
        >
          {formError && (
            <div className="sm:col-span-2 lg:col-span-5 rounded-lg bg-red-50 border border-red-200 px-3.5 py-2 text-xs text-red-700">
              {formError}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Número de unidad
            </label>
            <input
              required
              maxLength={FIELD_LIMITS.UNIT_NUMBER_MAX}
              value={unitNumber}
              onChange={(e) => setUnitNumber(e.target.value)}
              placeholder="304"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Piso</label>
            <input
              type="number"
              required
              min={-5}
              max={200}
              value={floor}
              onChange={(e) => setFloor(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Cuota mensual ($)
            </label>
            <input
              type="number"
              required
              min={0}
              max={100000}
              value={monthlyHoaDues}
              onChange={(e) => setMonthlyHoaDues(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Dueño (requerido)
            </label>
            <select
              required
              value={selectedOwnerUid}
              onChange={(e) => {
                const nextOwner = e.target.value;
                setSelectedOwnerUid(nextOwner);
                if (selectedTenantUid === nextOwner) {
                  setSelectedTenantUid('');
                }
              }}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              {eligibleOwnerMembers.length === 0 ? (
                <option value="">No hay dueños disponibles</option>
              ) : (
                <>
                  {ownerRoleMembers.length > 0 && (
                    <optgroup label="Dueños">
                      {ownerRoleMembers.map((m) => (
                        <option key={m.uid} value={m.uid}>
                          {m.name} ({m.email})
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {managementMembers.length > 0 && (
                    <optgroup label="Administración / Personal">
                      {managementMembers.map((m) => (
                        <option key={m.uid} value={m.uid}>
                          {m.name} — {formatRole(m.role)}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </>
              )}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Inquilino (opcional)
            </label>
            <select
              value={selectedTenantUid}
              onChange={(e) => setSelectedTenantUid(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="">Sin inquilino</option>
              {tenantRoleMembers
                .filter((m) => m.uid !== selectedOwnerUid)
                .map((m) => (
                  <option key={m.uid} value={m.uid}>
                    {m.name} ({m.email})
                  </option>
                ))}
            </select>
          </div>
          <div className="sm:col-span-2 lg:col-span-5 flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <Link
              to={`/p/${propertyId}/members`}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 underline underline-offset-2"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>¿Necesitas invitar un dueño o inquilino primero? Ir a Miembros</span>
            </Link>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting || eligibleOwnerMembers.length === 0}
                className="px-4 py-2 text-sm font-medium text-white rounded-lg disabled:opacity-50 cursor-pointer"
                style={{ backgroundColor: property?.accentColor }}
              >
                {submitting ? 'Guardando...' : 'Guardar unidad'}
              </button>
            </div>
          </div>
        </form>
      )}

      {isStaffOrAdmin && units.length > 0 && (
        <div className="relative max-w-sm w-full">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar unidad, dueño, inquilino, correo o teléfono..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-slate-400"
          />
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-14 px-5 animate-pulse bg-slate-50/40" />
          ))}
        </div>
      ) : filteredUnits.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 px-6 py-12 text-center">
          <Building className="h-8 w-8 text-slate-300 mx-auto mb-2.5" />
          <div className="text-sm font-medium text-slate-900">No se encontraron unidades</div>
          <p className="text-xs text-slate-500 mt-1">
            {isAdmin
              ? 'Agrega unidades y vincula cada una a un dueño (y opcionalmente un inquilino).'
              : isStaffOrAdmin
              ? 'Aún no hay unidades registradas por el administrador en esta propiedad.'
              : 'Tu cuenta aún no está vinculada a una unidad en esta propiedad.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <table className="w-full table-fixed md:table-auto text-sm text-left">
              <thead className="bg-slate-50/80 border-b border-slate-200 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-3.5 sm:px-5 py-3">Unidad</th>
                  <th className="hidden lg:table-cell px-4 lg:px-5 py-3">Piso</th>
                  {!isTenant && <th className="hidden md:table-cell px-4 lg:px-5 py-3">Dueño</th>}
                  <th className="hidden md:table-cell px-4 lg:px-5 py-3">Inquilino</th>
                  <th className="px-2.5 sm:px-5 py-3 w-28 sm:w-32 md:w-auto text-right">
                    <span className="md:hidden">Cuota</span>
                    <span className="hidden md:inline">Cuota mensual</span>
                  </th>
                  {isAdmin && (
                    <th className="hidden md:table-cell px-4 lg:px-5 py-3 text-right">Eliminar</th>
                  )}
                  <th className="md:hidden pl-1 pr-3 py-3 w-8" aria-label="Ver detalle" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUnits.map((u) => {
                  const hoaAmount = u.monthlyHoaDues ?? u.monthlyRent ?? 0;
                  const syncedOwner = isStaffOrAdmin ? resolveOwnerMember(u) : undefined;
                  const syncedTenant = isStaffOrAdmin ? resolveTenantMember(u) : undefined;

                  const ownerName = syncedOwner?.name || u.ownerName || '';
                  const ownerEmail = syncedOwner?.email || u.ownerEmail || '';
                  const ownerPhone = syncedOwner?.phone || u.ownerPhone || '';

                  const tenantName = syncedTenant?.name || u.residentName || '';
                  const tenantEmail = syncedTenant?.email || u.residentEmail || '';
                  const tenantPhone = syncedTenant?.phone || u.residentPhone || '';

                  const currentOwnerSelectValue = syncedOwner?.uid || '';
                  const currentTenantSelectValue = syncedTenant?.uid || '';
                  const ownerNeedsSync = isAdmin && (!u.ownerUid || !syncedOwner);

                  const tenantOptionsForRow = tenantRoleMembers.filter(
                    (m) => m.uid !== currentOwnerSelectValue
                  );
                  const extraLegacyTenant =
                    syncedTenant &&
                    syncedTenant.role !== 'tenant' &&
                    syncedTenant.uid !== currentOwnerSelectValue
                      ? syncedTenant
                      : null;

                  const isMobileSelected = mobileSelectedUnit?.id === u.id;
                  const mobilePeopleSummary = [
                    !isTenant && ownerName ? ownerName : null,
                    tenantName ? `Inq: ${tenantName}` : !isTenant ? 'Sin inquilino' : null,
                  ]
                    .filter(Boolean)
                    .join(' · ');

                  return (
                    <tr
                      key={u.id}
                      onClick={() => {
                        if (window.matchMedia('(max-width: 767px)').matches) {
                          setMobileUnitId(u.id);
                        }
                      }}
                      className={`cursor-pointer md:cursor-default transition-colors align-top ${
                        isMobileSelected
                          ? 'bg-slate-100/90 md:bg-transparent'
                          : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <td className="px-3.5 sm:px-5 py-3.5">
                        <div className="font-semibold text-slate-900 font-mono tabular-nums truncate">
                          Unidad {u.unitNumber}
                        </div>
                        <div className="md:hidden text-xs text-slate-500 mt-0.5 truncate">
                          Piso {u.floor}
                          {mobilePeopleSummary ? ` · ${mobilePeopleSummary}` : ''}
                        </div>
                        <div className="hidden md:block lg:hidden text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                          Piso {u.floor}
                        </div>
                      </td>
                      <td className="hidden lg:table-cell px-4 lg:px-5 py-3.5 text-slate-600 font-mono tabular-nums whitespace-nowrap">
                        Piso {u.floor}
                      </td>
                      {!isTenant && (
                        <td className="hidden md:table-cell px-4 lg:px-5 py-3.5">
                          {isAdmin ? (
                            <div className="space-y-1.5 min-w-[160px] lg:min-w-[210px] max-w-xs">
                              <select
                                aria-label={`Dueño asignado a la Unidad ${u.unitNumber}`}
                                value={currentOwnerSelectValue}
                                disabled={updatingUnitId === u.id}
                                onChange={(e) => handleReassignOwner(u, e.target.value)}
                                className={`w-full px-2.5 py-1.5 text-xs border rounded-lg bg-white text-slate-800 ${
                                  ownerNeedsSync
                                    ? 'border-amber-400 bg-amber-50/40'
                                    : 'border-slate-300'
                                }`}
                              >
                                {!currentOwnerSelectValue && (
                                  <option value="">
                                    {ownerName
                                      ? `${ownerName} (Vincular cuenta...)`
                                      : 'Seleccionar dueño...'}
                                  </option>
                                )}
                                {ownerRoleMembers.length > 0 && (
                                  <optgroup label="Dueños">
                                    {ownerRoleMembers.map((m) => (
                                      <option key={m.uid} value={m.uid}>
                                        {m.name} ({formatRole(m.role)})
                                      </option>
                                    ))}
                                  </optgroup>
                                )}
                                {managementMembers.length > 0 && (
                                  <optgroup label="Administración / Personal">
                                    {managementMembers.map((m) => (
                                      <option key={m.uid} value={m.uid}>
                                        {m.name} ({formatRole(m.role)})
                                      </option>
                                    ))}
                                  </optgroup>
                                )}
                              </select>
                              <div className="space-y-0.5 text-xs text-slate-500">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <Mail className="h-3 w-3 text-slate-400 shrink-0" />
                                  <span className="truncate">{ownerEmail || 'Sin correo'}</span>
                                </div>
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <Phone className="h-3 w-3 text-slate-400 shrink-0" />
                                  <span className={ownerPhone ? 'font-mono' : 'text-slate-400'}>
                                    {ownerPhone || 'Sin teléfono'}
                                  </span>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-1 min-w-[160px] lg:min-w-[200px]">
                              <div className="font-medium text-slate-900">
                                {ownerName || 'Sin dueño asignado'}
                              </div>
                              <div className="space-y-0.5 text-xs text-slate-500">
                                {ownerEmail && (
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <Mail className="h-3 w-3 text-slate-400 shrink-0" />
                                    <span className="truncate">{ownerEmail}</span>
                                  </div>
                                )}
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <Phone className="h-3 w-3 text-slate-400 shrink-0" />
                                  <span className={ownerPhone ? 'font-mono' : 'text-slate-400'}>
                                    {ownerPhone || 'Sin teléfono'}
                                  </span>
                                </div>
                              </div>
                            </div>
                          )}
                        </td>
                      )}
                      <td className="hidden md:table-cell px-4 lg:px-5 py-3.5">
                        {isAdmin ? (
                          <div className="space-y-1.5 min-w-[160px] lg:min-w-[210px] max-w-xs">
                            <select
                              aria-label={`Inquilino asignado a la Unidad ${u.unitNumber}`}
                              value={currentTenantSelectValue}
                              disabled={updatingUnitId === u.id}
                              onChange={(e) => handleReassignTenant(u, e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-800"
                            >
                              <option value="">
                                {!currentTenantSelectValue && tenantName
                                  ? `${tenantName} (Sin cuenta vinculada)`
                                  : 'Sin inquilino'}
                              </option>
                              {extraLegacyTenant && (
                                <option value={extraLegacyTenant.uid}>
                                  {extraLegacyTenant.name} ({formatRole(extraLegacyTenant.role)})
                                </option>
                              )}
                              {tenantOptionsForRow.map((m) => (
                                <option key={m.uid} value={m.uid}>
                                  {m.name} ({formatRole(m.role)})
                                </option>
                              ))}
                            </select>
                            {tenantName || tenantEmail || tenantPhone ? (
                              <div className="space-y-0.5 text-xs text-slate-500">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <Mail className="h-3 w-3 text-slate-400 shrink-0" />
                                  <span className="truncate">{tenantEmail || 'Sin correo'}</span>
                                </div>
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <Phone className="h-3 w-3 text-slate-400 shrink-0" />
                                  <span className={tenantPhone ? 'font-mono' : 'text-slate-400'}>
                                    {tenantPhone || 'Sin teléfono'}
                                  </span>
                                </div>
                              </div>
                            ) : (
                              <div className="text-xs text-slate-400">
                                Ocupada por dueño / sin inquilino
                              </div>
                            )}
                          </div>
                        ) : tenantName ? (
                          <div className="space-y-1 min-w-[160px] lg:min-w-[200px]">
                            <div className="font-medium text-slate-900">{tenantName}</div>
                            <div className="space-y-0.5 text-xs text-slate-500">
                              {tenantEmail && (
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <Mail className="h-3 w-3 text-slate-400 shrink-0" />
                                  <span className="truncate">{tenantEmail}</span>
                                </div>
                              )}
                              <div className="flex items-center gap-1.5 min-w-0">
                                <Phone className="h-3 w-3 text-slate-400 shrink-0" />
                                <span className={tenantPhone ? 'font-mono' : 'text-slate-400'}>
                                  {tenantPhone || 'Sin teléfono'}
                                </span>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">Sin inquilino</span>
                        )}
                      </td>
                      <td className="px-2.5 sm:px-5 py-3.5 text-right font-mono tabular-nums text-xs sm:text-sm font-medium text-slate-900 whitespace-nowrap">
                        ${hoaAmount.toLocaleString()}/mes
                      </td>
                      {isAdmin && (
                        <td className="hidden md:table-cell px-4 lg:px-5 py-3.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleDeleteUnit(u)}
                            className="p-1 text-slate-400 hover:text-red-600 inline-flex align-middle transition-colors cursor-pointer"
                            title="Eliminar unidad"
                            aria-label={`Eliminar unidad ${u.unitNumber}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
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
            Toca cualquier unidad para ver los datos de contacto o gestionar asignaciones.
          </p>
        </div>
      )}

      {/* Hoja inferior móvil: Detalle y gestión de unidad */}
      {mobileSelectedUnit && (() => {
        const u = mobileSelectedUnit;
        const hoaAmount = u.monthlyHoaDues ?? u.monthlyRent ?? 0;
        const syncedOwner = isStaffOrAdmin ? resolveOwnerMember(u) : undefined;
        const syncedTenant = isStaffOrAdmin ? resolveTenantMember(u) : undefined;

        const ownerName = syncedOwner?.name || u.ownerName || '';
        const ownerEmail = syncedOwner?.email || u.ownerEmail || '';
        const ownerPhone = syncedOwner?.phone || u.ownerPhone || '';

        const tenantName = syncedTenant?.name || u.residentName || '';
        const tenantEmail = syncedTenant?.email || u.residentEmail || '';
        const tenantPhone = syncedTenant?.phone || u.residentPhone || '';

        const currentOwnerSelectValue = syncedOwner?.uid || '';
        const currentTenantSelectValue = syncedTenant?.uid || '';
        const ownerNeedsSync = isAdmin && (!u.ownerUid || !syncedOwner);

        const tenantOptionsForRow = tenantRoleMembers.filter(
          (m) => m.uid !== currentOwnerSelectValue
        );
        const extraLegacyTenant =
          syncedTenant &&
          syncedTenant.role !== 'tenant' &&
          syncedTenant.uid !== currentOwnerSelectValue
            ? syncedTenant
            : null;

        return (
          <DetailPanelShell
            mobileOnly
            selectedKey={u.id}
            ariaLabel={`Detalle de la Unidad ${u.unitNumber}`}
            title={`Unidad ${u.unitNumber}`}
            accentColor={property?.accentColor}
            canDelete={isAdmin}
            deleteLabel="Eliminar unidad"
            onDelete={async () => {
              await handleDeleteUnit(u);
              setMobileUnitId(null);
            }}
            onClose={() => setMobileUnitId(null)}
            metadata={
              <>
                <span className="font-mono tabular-nums">Piso {u.floor}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums font-semibold text-slate-800">
                  ${hoaAmount.toLocaleString()}/mes
                </span>
              </>
            }
          >
            {actionError && (
              <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
                {actionError}
              </div>
            )}

            {/* Dueño */}
            {!isTenant && (
              <div className="space-y-2.5">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Dueño
                </div>
                {isAdmin ? (
                  <select
                    aria-label={`Dueño asignado a la Unidad ${u.unitNumber}`}
                    value={currentOwnerSelectValue}
                    disabled={updatingUnitId === u.id}
                    onChange={(e) => handleReassignOwner(u, e.target.value)}
                    className={`w-full min-h-[44px] px-3 py-2 text-sm border rounded-lg bg-white text-slate-800 ${
                      ownerNeedsSync ? 'border-amber-400 bg-amber-50/40' : 'border-slate-300'
                    }`}
                  >
                    {!currentOwnerSelectValue && (
                      <option value="">
                        {ownerName
                          ? `${ownerName} (Vincular cuenta...)`
                          : 'Seleccionar dueño...'}
                      </option>
                    )}
                    {ownerRoleMembers.length > 0 && (
                      <optgroup label="Dueños">
                        {ownerRoleMembers.map((m) => (
                          <option key={m.uid} value={m.uid}>
                            {m.name} ({formatRole(m.role)})
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {managementMembers.length > 0 && (
                      <optgroup label="Administración / Personal">
                        {managementMembers.map((m) => (
                          <option key={m.uid} value={m.uid}>
                            {m.name} ({formatRole(m.role)})
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                ) : (
                  <div className="text-sm font-semibold text-slate-900">
                    {ownerName || 'Sin dueño asignado'}
                  </div>
                )}

                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-1.5 text-xs text-slate-600">
                  <div className="flex items-center gap-2 min-w-0">
                    <Mail className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">{ownerEmail || 'Sin correo'}</span>
                  </div>
                  <div className="flex items-center gap-2 min-w-0">
                    <Phone className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    <span className={ownerPhone ? 'font-mono' : 'text-slate-400'}>
                      {ownerPhone || 'Sin teléfono'}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Inquilino */}
            <div className={`space-y-2.5 ${!isTenant ? 'pt-4 border-t border-slate-100' : ''}`}>
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Inquilino
              </div>
              {isAdmin ? (
                <select
                  aria-label={`Inquilino asignado a la Unidad ${u.unitNumber}`}
                  value={currentTenantSelectValue}
                  disabled={updatingUnitId === u.id}
                  onChange={(e) => handleReassignTenant(u, e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-800"
                >
                  <option value="">
                    {!currentTenantSelectValue && tenantName
                      ? `${tenantName} (Sin cuenta vinculada)`
                      : 'Sin inquilino'}
                  </option>
                  {extraLegacyTenant && (
                    <option value={extraLegacyTenant.uid}>
                      {extraLegacyTenant.name} ({formatRole(extraLegacyTenant.role)})
                    </option>
                  )}
                  {tenantOptionsForRow.map((m) => (
                    <option key={m.uid} value={m.uid}>
                      {m.name} ({formatRole(m.role)})
                    </option>
                  ))}
                </select>
              ) : (
                <div className="text-sm font-semibold text-slate-900">
                  {tenantName || 'Sin inquilino'}
                </div>
              )}

              {tenantName || tenantEmail || tenantPhone ? (
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-1.5 text-xs text-slate-600">
                  <div className="flex items-center gap-2 min-w-0">
                    <Mail className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">{tenantEmail || 'Sin correo'}</span>
                  </div>
                  <div className="flex items-center gap-2 min-w-0">
                    <Phone className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    <span className={tenantPhone ? 'font-mono' : 'text-slate-400'}>
                      {tenantPhone || 'Sin teléfono'}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-400">Ocupada por dueño / sin inquilino.</p>
              )}
            </div>
          </DetailPanelShell>
        );
      })()}
    </div>
  );
};
