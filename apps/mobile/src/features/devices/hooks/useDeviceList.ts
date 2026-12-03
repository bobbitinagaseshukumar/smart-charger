import { useMemo, useState } from 'react';
import { useMobileApp } from '../../../context/MobileAppContext';

export function useDeviceList() {
  const { devices, selectedDevice, selectDevice, dashboardLoading, dashboardError, refreshDashboard } =
    useMobileApp();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ONLINE' | 'OFFLINE'>('ALL');
  const [roomFilter, setRoomFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'newest' | 'name_asc' | 'last_seen'>('newest');

  const filteredDevices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = devices.filter((dev) => {
      if (statusFilter === 'ONLINE' && !dev.isOnline) return false;
      if (statusFilter === 'OFFLINE' && dev.isOnline) return false;
      if (roomFilter === 'UNASSIGNED' && dev.roomId) return false;
      if (roomFilter !== 'ALL' && roomFilter !== 'UNASSIGNED' && dev.roomId !== roomFilter) {
        return false;
      }
      if (!q) return true;
      return (
        dev.name.toLowerCase().includes(q) ||
        dev.publicDeviceId.toLowerCase().includes(q) ||
        dev.model.toLowerCase().includes(q) ||
        (dev.roomName ?? '').toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'name_asc') return a.name.localeCompare(b.name);
      if (sortBy === 'last_seen') {
        return (
          (b.lastSeenAt ? new Date(b.lastSeenAt).getTime() : 0) -
          (a.lastSeenAt ? new Date(a.lastSeenAt).getTime() : 0)
        );
      }
      return new Date(b.pairedAt).getTime() - new Date(a.pairedAt).getTime();
    });
  }, [devices, searchQuery, statusFilter, roomFilter, sortBy]);

  return {
    devices: filteredDevices,
    totalCount: devices.length,
    selectedDevice,
    selectDevice,
    searchQuery,
    setSearchQuery,
    statusFilter,
    setStatusFilter,
    roomFilter,
    setRoomFilter,
    sortBy,
    setSortBy,
    loading: dashboardLoading,
    error: dashboardError,
    refresh: refreshDashboard,
  };
}
