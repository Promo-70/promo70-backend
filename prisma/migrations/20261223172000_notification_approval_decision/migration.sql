-- PL-18: aprobación o rechazo comunicado a quien originó la solicitud (distinto de APPROVAL_PENDING).
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'APPROVAL_DECISION';
