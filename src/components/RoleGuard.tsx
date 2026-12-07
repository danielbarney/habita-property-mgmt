import React from 'react';
import { ShieldAlert } from 'lucide-react';
import { useProperty } from '../contexts/PropertyContext';
import { formatRole } from '../lib/esLabels';
import { Role } from '../types/models';

export const RoleGuard: React.FC<{
  allowedRoles: Role[];
  children: React.ReactNode;
}> = ({ allowedRoles, children }) => {
  const { role } = useProperty();

  if (!role || !allowedRoles.includes(role)) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 px-8 py-14 text-center">
        <ShieldAlert className="h-9 w-9 text-amber-600 mx-auto mb-3" />
        <h2 className="text-base font-semibold text-slate-900">Sección restringida</h2>
        <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
          Tu rol actual en esta propiedad (<span className="font-medium">{formatRole(role)}</span>)
          no tiene permisos para acceder a esta vista de gestión.
        </p>
      </div>
    );
  }

  return <>{children}</>;
};
