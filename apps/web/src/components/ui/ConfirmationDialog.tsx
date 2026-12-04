import React from 'react';
import { AppModal } from './AppModal';
import { AppButton } from './AppButton';

export interface ConfirmationDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'primary';
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmationDialog: React.FC<ConfirmationDialogProps> = ({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  loading = false,
  onConfirm,
  onCancel,
}) => {
  return (
    <AppModal open={open} title={title} onClose={onCancel}>
      <p style={{ margin: '0 0 20px', fontSize: 14, color: 'var(--text-secondary)' }}>
        {message}
      </p>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
        <AppButton variant="secondary" onClick={onCancel} disabled={loading}>
          {cancelLabel}
        </AppButton>
        <AppButton variant={variant} onClick={onConfirm} loading={loading}>
          {confirmLabel}
        </AppButton>
      </div>
    </AppModal>
  );
};
