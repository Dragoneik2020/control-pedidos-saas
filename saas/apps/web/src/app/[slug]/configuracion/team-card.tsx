'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

export interface MemberItem {
  userId: string;
  email: string;
  name: string | null;
  role: string;
  status: string;
  createdAt: string;
}

export interface PendingInvitation {
  id: string;
  email: string;
  role: string;
  expiresAt: string;
}

const ROLE_LABEL: Record<string, string> = {
  owner: 'Dueño',
  admin: 'Administrador',
  operator: 'Operador',
};

interface TeamCardProps {
  tenantId: string;
  members: MemberItem[];
  invitations: PendingInvitation[];
  canManage: boolean;
  isOwner: boolean;
  currentUserId: string;
}

export default function TeamCard({
  tenantId,
  members,
  invitations,
  canManage,
  isOwner,
  currentUserId,
}: TeamCardProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('operator');
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  interface InviteResponse {
    kind?: string;
    inviteUrl?: string;
    message?: string;
  }

  async function call(path: string, init: RequestInit): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/tenants/${tenantId}/members${path}`, init);
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        setError(typeof data.message === 'string' ? data.message : 'No se pudo completar la acción.');
        return false;
      }
      if (path === '') {
        const data = (await res.json().catch(() => ({}))) as InviteResponse;
        if (data.kind === 'invitation' && data.inviteUrl) {
          setInviteUrl(data.inviteUrl);
          setCopied(false);
        }
      }
      router.refresh();
      return true;
    } catch {
      setError('Sin conexión con el servidor.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function invite(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const ok = await call('', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, role }),
    });
    if (ok) setEmail('');
  }

  return (
    <section className="panel-card">
      <h2>Equipo</h2>
      <ul className="team-list">
        {members.map((member) => (
          <li key={member.userId}>
            <div className="team-member">
              <strong>{member.name ?? member.email}</strong>
              <span className="team-email">{member.email}</span>
            </div>
            {isOwner && member.userId !== currentUserId ? (
              <select
                value={member.role}
                disabled={busy}
                aria-label={`Rol de ${member.email}`}
                onChange={(e) => {
                  void call(`/${member.userId}`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ role: e.target.value }),
                  });
                }}
              >
                <option value="owner">Dueño</option>
                <option value="admin">Administrador</option>
                <option value="operator">Operador</option>
              </select>
            ) : (
              <span className="pill">{ROLE_LABEL[member.role] ?? member.role}</span>
            )}
            {canManage && member.userId !== currentUserId ? (
              <button
                className="button button-ghost team-remove"
                type="button"
                disabled={busy}
                onClick={() => {
                  if (!window.confirm(`¿Quitar a ${member.email} del equipo?`)) return;
                  void call(`/${member.userId}`, { method: 'DELETE' });
                }}
              >
                Quitar
              </button>
            ) : null}
          </li>
        ))}
      </ul>

      {invitations.length > 0 ? (
        <ul className="team-list team-invitations">
          {invitations.map((invitation) => (
            <li key={invitation.id}>
              <div className="team-member">
                <strong className="team-invite-email">{invitation.email}</strong>
                <span className="team-email">
                  Invitación pendiente · {ROLE_LABEL[invitation.role] ?? invitation.role}
                </span>
              </div>
              {canManage ? (
                <button
                  className="button button-ghost team-remove"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (!window.confirm(`¿Revocar la invitación a ${invitation.email}?`)) return;
                    void call(`/invitations/${invitation.id}`, { method: 'DELETE' });
                  }}
                >
                  Revocar
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {canManage ? (
        <form className="team-invite" onSubmit={invite}>
          <div className="field">
            <label htmlFor="invite-email">Invitar por correo</label>
            <input
              id="invite-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="correo@ejemplo.cl"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="invite-role">Rol</label>
            <select id="invite-role" value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="operator">Operador</option>
              <option value="admin">Administrador</option>
            </select>
          </div>
          <button className="button button-primary" type="submit" disabled={busy}>
            {busy ? 'Enviando…' : 'Invitar'}
          </button>
        </form>
      ) : null}

      {inviteUrl ? (
        <div className="invite-link" role="status">
          <p>Enlace de invitación generado (válido 7 días):</p>
          <code>{inviteUrl}</code>
          <div className="invite-link-actions">
            <button
              className="button button-ghost"
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(inviteUrl).then(() => setCopied(true));
              }}
            >
              {copied ? 'Copiado ✓' : 'Copiar enlace'}
            </button>
          </div>
        </div>
      ) : null}

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <p className="field-hint">
        Si el correo aún no tiene cuenta, se genera un enlace para que entre con Google y acepte.
      </p>
    </section>
  );
}
