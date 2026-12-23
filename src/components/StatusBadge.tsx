export default function StatusBadge({ status }: { status: string }) {
  const s = status.toUpperCase();
  const map: Record<string,string> = {
    ACTIVE:'badge-green', COMPLETED:'badge-green', APPROVED:'badge-green', ACCOUNT_CREATED:'badge-green', KYC_VERIFIED:'badge-green', VERIFIED:'badge-green', SENT:'badge-green', POSTED:'badge-green', SUCCESS:'badge-green', RESOLVED:'badge-green',
    PENDING:'badge-amber', SUBMITTED:'badge-amber', UNDER_REVIEW:'badge-amber', KYC_PENDING:'badge-amber', OTP_PENDING:'badge-amber', SUBMITTED_TO_CBS:'badge-amber', PENDING_RECONCILIATION:'badge-amber', INFO_REQUESTED:'badge-amber', CREATED:'badge-amber', OPEN:'badge-amber',
    REJECTED:'badge-red', FAILED:'badge-red', LOCKED:'badge-red', KYC_FAILED:'badge-red', CANCELLED:'badge-red', REVERSED:'badge-red',
  };
  const cls = map[s] || 'badge-slate';
  return <span className={`badge ${cls}`}>{s.replaceAll('_',' ')}</span>;
}
