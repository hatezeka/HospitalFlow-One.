import React from 'react';

import { AdminDashboard } from '../admin/AdminDashboard';
import { CleanerDashboard } from '../cleaner/CleanerDashboard';
import { DoctorDashboard } from '../doctor/DoctorDashboard';
import { NurseDashboard } from '../nurse/NurseDashboard';
import { PatientDashboard } from '../patient/PatientDashboard';

import type { AppRole } from './roles';

type RoleDashboardProps = {
  role: AppRole;
};

export function RoleDashboard({ role }: RoleDashboardProps) {
  switch (role) {
    case 'ADMIN':
      return <AdminDashboard />;

    case 'DOCTOR':
      return <DoctorDashboard />;

    case 'NURSE':
      return <NurseDashboard />;

    case 'PATIENT':
      return <PatientDashboard />;

    case 'CLEANER':
      return <CleanerDashboard />;

    default: {
      const exhaustiveCheck: never = role;
      return exhaustiveCheck;
    }
  }
}
