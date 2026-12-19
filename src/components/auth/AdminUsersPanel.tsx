import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  ShieldCheck,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import { ROLE_DISPLAY_NAMES, useAuth } from '../../contexts/AuthContext.tsx';
import { econovaApi } from '../../services/api.ts';
import type { AuthUser } from '../../types/econova.ts';

export const AdminUsersPanel: React.FC = () => {
  const { user } = useAuth();
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!user || user.role !== 'admin') return;
    let active = true;
    setLoading(true);
    econovaApi.auth
      .listUsers()
      .then((res) => {
        if (active) {
          setUsers(res.users);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load user directory.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user]);

  if (!user || user.role !== 'admin') {
    return null;
  }

  const handleToggleDisabled = async (target: AuthUser) => {
    setBusyId(target.id);
    setError(null);
    try {
      const res = await econovaApi.auth.setUserDisabled(target.id, !target.disabled);
      setUsers(res.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update account status.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#D8F3DC] text-[#1B4332] flex items-center justify-center">
            <Users className="w-4 h-4" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold text-[#0F172A]">
              Admin User &amp; Access Directory
            </h2>
            <p className="text-xs text-[#475569]">
              Visible to Admin accounts only · Manage workspace access and disable compromised accounts
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#D8F3DC] text-[#1B4332] text-xs font-semibold">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>{users.length} Registered</span>
        </span>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 py-4 text-xs text-[#475569]">
          <Loader2 className="w-4 h-4 animate-spin text-[#1B4332]" />
          <span>Loading user directory...</span>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] text-[#475569]">
                <th className="py-2.5 pr-4 font-semibold">User</th>
                <th className="py-2.5 pr-4 font-semibold">Role</th>
                <th className="py-2.5 pr-4 font-semibold">Status</th>
                <th className="py-2.5 pr-4 font-semibold">Last Sign-In</th>
                <th className="py-2.5 text-right font-semibold">Access Control</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => {
                const isSelf = u.id === user.id;
                return (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="py-3 pr-4">
                      <p className="font-semibold text-[#0F172A]">{u.fullName}</p>
                      <p className="text-[11px] text-[#475569]">
                        {u.email}
                        {u.organization ? ` · ${u.organization}` : ''}
                      </p>
                    </td>
                    <td className="py-3 pr-4 font-medium text-[#0F172A]">
                      {ROLE_DISPLAY_NAMES[u.role]}
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold ${
                          u.disabled
                            ? 'bg-red-50 text-red-700'
                            : 'bg-[#D8F3DC] text-[#1B4332]'
                        }`}
                      >
                        {u.disabled ? (
                          <>
                            <UserX className="w-3 h-3" />
                            <span>Disabled</span>
                          </>
                        ) : (
                          <>
                            <UserCheck className="w-3 h-3" />
                            <span>Active</span>
                          </>
                        )}
                      </span>
                    </td>
                    <td className="py-3 pr-4 font-mono text-[11px] text-[#475569]">
                      {u.lastLoginAt
                        ? new Date(u.lastLoginAt).toLocaleString('en-US', {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : '—'}
                    </td>
                    <td className="py-3 text-right">
                      {isSelf ? (
                        <span className="text-[11px] text-slate-400">Current session</span>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === u.id}
                          onClick={() => handleToggleDisabled(u)}
                          className={`px-2.5 py-1 rounded-lg border font-semibold cursor-pointer ${
                            u.disabled
                              ? 'border-[#1B4332]/40 text-[#1B4332] hover:bg-[#D8F3DC]/40'
                              : 'border-red-200 text-red-700 hover:bg-red-50'
                          }`}
                        >
                          {busyId === u.id
                            ? 'Updating...'
                            : u.disabled
                            ? 'Re-enable'
                            : 'Disable'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
