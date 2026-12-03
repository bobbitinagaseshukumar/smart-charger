import React, { useState } from 'react';
import { FolderPlus, Layers, Trash2, Edit2 } from 'lucide-react';
import type { DeviceGroup, DeviceRoom, SmartSwitchDevice } from '@smart-switch/shared-types';
import { AppButton, AppInput } from '../../components';
import { webServices } from '../../services/webServices';

export interface RoomsAndGroupsManagerProps {
  rooms: DeviceRoom[];
  groups: DeviceGroup[];
  devices: SmartSwitchDevice[];
  onChanged: () => Promise<void>;
}

export const RoomsAndGroupsManager: React.FC<RoomsAndGroupsManagerProps> = ({
  rooms,
  groups,
  devices,
  onChanged,
}) => {
  const [newRoomName, setNewRoomName] = useState('');
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [editingRoomName, setEditingRoomName] = useState('');
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ error?: boolean; text: string } | null>(null);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoomName.trim() || busy) return;
    setBusy(true);
    setMsg(null);
    const res = await webServices.device.createRoom({ name: newRoomName.trim() });
    setBusy(false);
    if (res.ok) {
      setNewRoomName('');
      await onChanged();
      setMsg({ text: `Room "${res.data.name}" created.` });
    } else {
      setMsg({ error: true, text: res.error.message });
    }
  };

  const handleRenameRoom = async (roomId: string) => {
    if (!editingRoomName.trim() || busy) return;
    setBusy(true);
    setMsg(null);
    const res = await webServices.device.updateRoom(roomId, { name: editingRoomName.trim() });
    setBusy(false);
    if (res.ok) {
      setEditingRoomId(null);
      setEditingRoomName('');
      await onChanged();
      setMsg({ text: `Room renamed to "${res.data.name}".` });
    } else {
      setMsg({ error: true, text: res.error.message });
    }
  };

  const handleDeleteRoom = async (roomId: string) => {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    const res = await webServices.device.deleteRoom(roomId);
    setBusy(false);
    if (res.ok) {
      await onChanged();
      setMsg({ text: 'Empty room deleted.' });
    } else {
      setMsg({ error: true, text: res.error.message });
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim() || busy) return;
    setBusy(true);
    setMsg(null);
    const res = await webServices.device.createGroup({
      name: newGroupName.trim(),
      description: newGroupDesc.trim() || null,
    });
    setBusy(false);
    if (res.ok) {
      setNewGroupName('');
      setNewGroupDesc('');
      await onChanged();
      setMsg({ text: `Group "${res.data.name}" created.` });
    } else {
      setMsg({ error: true, text: res.error.message });
    }
  };

  const handleDeleteGroup = async (groupId: string) => {
    if (busy) return;
    setBusy(true);
    const res = await webServices.device.deleteGroup(groupId);
    setBusy(false);
    if (res.ok) {
      await onChanged();
      setMsg({ text: 'Device group deleted.' });
    } else {
      setMsg({ error: true, text: res.error.message });
    }
  };

  return (
    <div className="grid-2" style={{ marginBottom: 20 }}>
      <div className="card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
          <FolderPlus size={18} color="var(--accent)" />
          <h2 className="card-title" style={{ margin: 0 }}>Rooms</h2>
        </div>
        <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 0 }}>
          Organize switches by location (Home, Bedroom, Office). Only empty rooms can be deleted — devices remain preserved.
        </p>

        <form onSubmit={handleCreateRoom} style={{ display: 'flex', gap: 8, alignItems: 'flex-end', marginBottom: 14 }}>
          <div style={{ flex: 1 }}>
            <AppInput
              label="New Room Name"
              placeholder="e.g., Bedroom, Office"
              value={newRoomName}
              onChange={(e) => setNewRoomName(e.target.value)}
            />
          </div>
          <AppButton type="submit" size="sm" loading={busy} disabled={busy}>
            Create Room
          </AppButton>
        </form>

        {rooms.length === 0 ? (
          <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No rooms created yet.</p>
        ) : (
          rooms.map((room) => (
            <div key={room.id} className="activity-row">
              {editingRoomId === room.id ? (
                <div style={{ display: 'flex', gap: 8, flex: 1, alignItems: 'center' }}>
                  <input
                    className="input"
                    value={editingRoomName}
                    onChange={(e) => setEditingRoomName(e.target.value)}
                  />
                  <AppButton size="sm" onClick={() => void handleRenameRoom(room.id)}>
                    Save
                  </AppButton>
                  <AppButton size="sm" variant="ghost" onClick={() => setEditingRoomId(null)}>
                    Cancel
                  </AppButton>
                </div>
              ) : (
                <>
                  <div>
                    <strong style={{ fontSize: 14 }}>{room.name}</strong>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {room.deviceCount ?? devices.filter((d) => d.roomId === room.id).length} devices
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <AppButton
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setEditingRoomId(room.id);
                        setEditingRoomName(room.name);
                      }}
                    >
                      <Edit2 size={13} />
                    </AppButton>
                    <AppButton
                      size="sm"
                      variant="danger"
                      disabled={busy}
                      onClick={() => void handleDeleteRoom(room.id)}
                    >
                      <Trash2 size={13} />
                    </AppButton>
                  </div>
                </>
              )}
            </div>
          ))
        )}
      </div>

      <div className="card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
          <Layers size={18} color="var(--accent)" />
          <h2 className="card-title" style={{ margin: 0 }}>Custom Groups</h2>
        </div>
        <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 0 }}>
          Group multiple SMART SWITCH units across rooms (e.g., Travel Kit, Nightstand Devices).
        </p>

        <form onSubmit={handleCreateGroup} style={{ display: 'grid', gap: 8, marginBottom: 14 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
            <div style={{ flex: 1 }}>
              <AppInput
                label="New Group Name"
                placeholder="e.g., Travel Kit"
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
              />
            </div>
            <AppButton type="submit" size="sm" loading={busy} disabled={busy}>
              Create Group
            </AppButton>
          </div>
          <AppInput
            label="Description (Optional)"
            placeholder="Devices carried for trips"
            value={newGroupDesc}
            onChange={(e) => setNewGroupDesc(e.target.value)}
          />
        </form>

        {groups.length === 0 ? (
          <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No custom groups created yet.</p>
        ) : (
          groups.map((grp) => (
            <div key={grp.id} className="activity-row">
              <div>
                <strong style={{ fontSize: 14 }}>{grp.name}</strong>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  {grp.deviceCount} devices {grp.description ? `• ${grp.description}` : ''}
                </div>
              </div>
              <AppButton
                size="sm"
                variant="danger"
                disabled={busy}
                onClick={() => void handleDeleteGroup(grp.id)}
              >
                <Trash2 size={13} />
              </AppButton>
            </div>
          ))
        )}

        {msg && (
          <p
            role={msg.error ? 'alert' : 'status'}
            style={{ fontSize: 13, color: msg.error ? 'var(--danger)' : 'var(--success)', marginTop: 10 }}
          >
            {msg.text}
          </p>
        )}
      </div>
    </div>
  );
};
