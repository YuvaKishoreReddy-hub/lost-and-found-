import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  SearchCheck,
  ShieldAlert,
  XCircle,
} from 'lucide-react';

interface StatusLabelProps {
  status: string;
  className?: string;
}

const STATUS_MAP: Record<
  string,
  { label: string; colorClass: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  open: {
    label: 'Open Case',
    colorClass: 'text-cyan-300',
    Icon: Clock,
  },
  matched: {
    label: 'Potential Match',
    colorClass: 'text-amber-300',
    Icon: SearchCheck,
  },
  recovered: {
    label: 'Recovered',
    colorClass: 'text-emerald-300',
    Icon: CheckCircle2,
  },
  flagged: {
    label: 'Flagged',
    colorClass: 'text-rose-300',
    Icon: ShieldAlert,
  },
  potential: {
    label: 'Potential Match — Verification Required',
    colorClass: 'text-amber-300',
    Icon: SearchCheck,
  },
  claimed: {
    label: 'Claim Under Admin Review',
    colorClass: 'text-cyan-300',
    Icon: Clock,
  },
  confirmed: {
    label: 'Confirmed & Recovered',
    colorClass: 'text-emerald-300',
    Icon: CheckCircle2,
  },
  dismissed: {
    label: 'Dismissed',
    colorClass: 'text-slate-400',
    Icon: XCircle,
  },
  pending: {
    label: 'Pending Review',
    colorClass: 'text-amber-300',
    Icon: Clock,
  },
  approved: {
    label: 'Approved',
    colorClass: 'text-emerald-300',
    Icon: CheckCircle2,
  },
  rejected: {
    label: 'Rejected',
    colorClass: 'text-rose-300',
    Icon: AlertTriangle,
  },
};

export const StatusLabel: React.FC<StatusLabelProps> = ({
  status,
  className = '',
}) => {
  const entry = STATUS_MAP[status] || {
    label: status,
    colorClass: 'text-slate-300',
    Icon: Clock,
  };
  const { Icon, label, colorClass } = entry;

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${colorClass} ${className}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
};
