import React, { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import {
  spacing,
  type DeviceGroup,
  type DeviceRoom,
} from '@smart-switch/shared-types';
import { useMobileApp } from '../../../context/MobileAppContext';
import { mobileServices } from '../../../services/mobileServices';
import { AppButton, AppCard, AppInput } from '../../../components/MobileUI';

export const DeviceRoomsScreen: React.FC = () => {
  const { palette, devices, refreshDashboard } = useMobileApp();
  const [rooms, setRooms] = useState<DeviceRoom[]>([]);
  const [groups, setGroups] = useState<DeviceGroup[]>([]);
  const [newRoomName, setNewRoomName] = useState('');
  const [newGroupName, setNewGroupName] = useState('');
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [editingRoomName, setEditingRoomName] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const loadAll = async () => {
    setBusy(true);
    const [rRes, gRes] = await Promise.all([
      mobileServices.device.listRooms(),
      mobileServices.device.listGroups(),
    ]);
    setBusy(false);
    if (rRes.ok) setRooms(rRes.data);
    if (gRes.ok) setGroups(gRes.data);
  };

  useEffect(() => {
    void loadAll();
  }, []);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={{ padding: spacing.lg }}
      refreshControl={<RefreshControl refreshing={busy} onRefresh={() => void loadAll()} />}
    >
      <AppCard>
        <Text style={{ fontSize: 17, fontWeight: '800', color: palette.textPrimary, marginBottom: 6 }}>
          Manage Rooms
        </Text>
        <Text style={{ fontSize: 12, color: palette.textMuted, marginBottom: 12 }}>
          Create rooms (Home, Bedroom, Office) and organize your switches. Empty rooms can be deleted safely without affecting devices.
        </Text>
        <AppInput
          label="New Room Name"
          placeholder="e.g., Study Room"
          value={newRoomName}
          onChangeText={setNewRoomName}
        />
        <AppButton
          title="Create Room"
          loading={busy}
          onPress={async () => {
            if (!newRoomName.trim()) return;
            setBusy(true);
            const res = await mobileServices.device.createRoom({ name: newRoomName.trim() });
            setBusy(false);
            if (res.ok) {
              setNewRoomName('');
              await Promise.all([loadAll(), refreshDashboard()]);
              setMsg(`Room "${res.data.name}" created.`);
            } else {
              setMsg(res.error.message);
            }
          }}
        />
      </AppCard>

      {rooms.map((room) => (
        <AppCard key={room.id}>
          {editingRoomId === room.id ? (
            <>
              <AppInput label="Rename Room" value={editingRoomName} onChangeText={setEditingRoomName} />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <AppButton
                  title="Save"
                  size="sm"
                  onPress={async () => {
                    if (!editingRoomName.trim()) return;
                    const res = await mobileServices.device.updateRoom(room.id, {
                      name: editingRoomName.trim(),
                    });
                    if (res.ok) {
                      setEditingRoomId(null);
                      await Promise.all([loadAll(), refreshDashboard()]);
                    } else {
                      setMsg(res.error.message);
                    }
                  }}
                />
                <AppButton title="Cancel" size="sm" variant="outline" onPress={() => setEditingRoomId(null)} />
              </View>
            </>
          ) : (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700', fontSize: 15, color: palette.textPrimary }}>{room.name}</Text>
                <Text style={{ fontSize: 12, color: palette.textMuted }}>
                  {room.deviceCount ?? devices.filter((d) => d.roomId === room.id).length} assigned devices
                </Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <AppButton
                  title="Rename"
                  size="sm"
                  variant="outline"
                  onPress={() => {
                    setEditingRoomId(room.id);
                    setEditingRoomName(room.name);
                  }}
                />
                <AppButton
                  title="Delete"
                  size="sm"
                  variant="danger"
                  onPress={async () => {
                    const res = await mobileServices.device.deleteRoom(room.id);
                    if (res.ok) {
                      await Promise.all([loadAll(), refreshDashboard()]);
                      setMsg('Empty room deleted.');
                    } else {
                      setMsg(res.error.message);
                    }
                  }}
                />
              </View>
            </View>
          )}
        </AppCard>
      ))}

      <AppCard>
        <Text style={{ fontSize: 17, fontWeight: '800', color: palette.textPrimary, marginBottom: 8 }}>
          Custom Groups
        </Text>
        <AppInput
          label="New Group Name"
          placeholder="e.g., Travel Kit"
          value={newGroupName}
          onChangeText={setNewGroupName}
        />
        <AppButton
          title="Create Group"
          variant="secondary"
          onPress={async () => {
            if (!newGroupName.trim()) return;
            const res = await mobileServices.device.createGroup({ name: newGroupName.trim() });
            if (res.ok) {
              setNewGroupName('');
              await loadAll();
              setMsg(`Group "${res.data.name}" created.`);
            } else {
              setMsg(res.error.message);
            }
          }}
        />
      </AppCard>

      {groups.map((grp) => (
        <AppCard key={grp.id}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View>
              <Text style={{ fontWeight: '700', color: palette.textPrimary }}>{grp.name}</Text>
              <Text style={{ fontSize: 12, color: palette.textMuted }}>{grp.deviceCount} devices</Text>
            </View>
            <AppButton
              title="Delete"
              size="sm"
              variant="danger"
              onPress={async () => {
                const res = await mobileServices.device.deleteGroup(grp.id);
                if (res.ok) await loadAll();
              }}
            />
          </View>
        </AppCard>
      ))}

      {msg && <Text style={{ color: palette.info, fontSize: 13, marginTop: 6 }}>{msg}</Text>}
    </ScrollView>
  );
};
