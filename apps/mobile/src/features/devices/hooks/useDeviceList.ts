import { useMemo, useState } from 'react';
import { useMobileApp } from '../../../context/MobileAppContext';

export function useDeviceList() {
  const { devices, selectedDevice, selectDevice, dashboardLoading, dashboardError, refreshDashboard } =
    useMobileApp();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ONLINE' | 'OFFLINE'>('ALL');

  const filteredDevices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return devices.filter((dev) => {
      if (statusFilter === 'ONLINE' && !dev.isOnline) return false;
      if (statusFilter === 'OFFLINE' && dev.isOnline) return false;
      if (!q) return true;
      return (
        dev.name.toLowerCase().includes(q) ||
        dev.publicDeviceId.toLowerCase().includes(q)
      );
    });
  }, [devices, searchQuery, statusFilter]);

  return {
    devices: filteredDevices,
    totalCount: devices.length,
    selectedDevice,
    selectDevice,
    searchQuery,
    setSearchQuery,
    statusFilter,
    setStatusFilter,
    loading: dashboardLoading,
    error: dashboardError,
    refresh: refreshDashboard,
  };
}
