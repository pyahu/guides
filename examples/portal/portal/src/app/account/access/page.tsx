'use client';
import { useState, useEffect } from 'react';
import { Badge, Button, Card, DataState, Dialog, Select } from '@pyahu/react';
import { api, mutation } from '@example/session-client';
import type { components } from '@example/session-client/schema';
import zones from '@example/session-client/zones';
import Portal from '@example/platform-ui';

type Member = components['schemas']['Session'];
type Role = Member['access']['applications'][number]['role'];
type Directory = { members: Member[]; next?: string };
const path = '/api/platform/members';
const copy = {
  en: {
    intro: 'Accounts appear after their first sign-in. Assign each application separately.',
    you: 'You',
    admin: 'Administrator',
    member: 'Member',
    edit: 'Edit access',
    save: 'Save changes',
    saving: 'Saving…',
    cancel: 'Cancel',
    portal: 'Portal role',
    hint: 'Administrators manage other accounts. Application access is separate.',
    none: 'No access',
    viewer: 'Viewer',
    operator: 'Operator',
    title: 'Applications',
    roles: 'Viewers can open an app. Operators can also run actions.',
    error: 'Unable to load users',
    retry: 'Try again',
    loading: 'Loading users…',
    saved: 'Access updated',
    failed: 'Could not save. Check the connection and try again.',
    conflict: 'This account changed. Close the editor to reload it.',
    prev: 'Previous',
    next: 'Next',
  },
  pt: {
    intro: 'As contas aparecem após o primeiro login. Defina o acesso a cada aplicativo.',
    you: 'Você',
    admin: 'Administrador',
    member: 'Membro',
    edit: 'Editar acesso',
    save: 'Salvar alterações',
    saving: 'Salvando…',
    cancel: 'Cancelar',
    portal: 'Perfil do portal',
    hint: 'Administradores gerenciam outras contas. O acesso aos aplicativos é independente.',
    none: 'Sem acesso',
    viewer: 'Leitor',
    operator: 'Operador',
    title: 'Aplicativos',
    roles: 'Leitores podem abrir um aplicativo. Operadores também podem executar ações.',
    error: 'Não foi possível carregar os usuários',
    retry: 'Tentar novamente',
    loading: 'Carregando usuários…',
    saved: 'Acesso atualizado',
    failed: 'Não foi possível salvar. Verifique a conexão e tente de novo.',
    conflict: 'Esta conta mudou. Feche o editor para recarregá-la.',
    prev: 'Anterior',
    next: 'Próxima',
  },
};

export default function AccessPage() {
  return (
    <Portal path="/account/access">
      {(pt, check, session) => <Accounts pt={pt} check={check} self={session.userId} />}
    </Portal>
  );
}

function Accounts({ pt, check, self }: { pt: boolean; check: () => void; self: string }) {
  const t = pt ? copy.pt : copy.en;
  const [bookmarks, setBookmarks] = useState<string[]>([]);
  const [reload, setReload] = useState(0);
  const [data, setData] = useState<Directory | 'error'>();
  const [editing, setEditing] = useState<Member>();
  const [saved, setSaved] = useState(false);
  const after = bookmarks.at(-1);
  useEffect(() => {
    const abort = new AbortController();
    async function load() {
      try {
        const { response, data } = await api.GET(path, { params: { query: { after } }, signal: abort.signal });
        if (abort.signal.aborted) return;
        if (response.status === 401 || response.status === 403) check();
        setData(data ?? 'error');
      } catch {
        if (!abort.signal.aborted) setData('error');
      }
    }
    void load();
    return () => abort.abort();
  }, [after, reload, check]);
  function reset(saved = false) {
    setSaved(saved);
    setEditing(undefined);
    setData(undefined);
    setReload((n) => n + 1);
  }
  return (
    <div className="members">
      <p>{t.intro}</p>
      {saved && <p role="status">{t.saved}</p>}
      {data === 'error' ? (
        <DataState state="error" title={t.error} action={<Button onClick={() => reset()}>{t.retry}</Button>} />
      ) : !data ? (
        <DataState state="loading" title={t.loading} />
      ) : (
        <Card>
          <ul>
            {data.members.map((member) => (
              <li key={member.userId}>
                <div>
                  <strong>{member.displayName}</strong> {self === member.userId && <Badge>{t.you}</Badge>}
                  <small>{member.userId}</small>
                  <div className="grants">
                    <Badge>{member.access.administrator ? t.admin : t.member}</Badge>
                    {zones.map((zone) => {
                      const role = member.access.applications.find((entry) => entry.app === zone.id)?.role;
                      return role ? (
                        <span key={zone.id}>
                          {pt ? zone.pt : zone.en} · {t[role]}
                        </span>
                      ) : null;
                    })}
                  </div>
                </div>
                {self !== member.userId && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setEditing(member);
                      setSaved(false);
                    }}
                  >
                    {t.edit}
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {(after || data.next) && (
            <div className="member-actions">
              <Button
                variant="secondary"
                disabled={!after}
                onClick={() => {
                  setBookmarks(bookmarks.slice(0, -1));
                  reset();
                }}
              >
                {t.prev}
              </Button>
              <Button
                disabled={!data.next}
                onClick={() => {
                  setBookmarks([...bookmarks, data.next!]);
                  reset();
                }}
              >
                {t.next}
              </Button>
            </div>
          )}
        </Card>
      )}
      {editing && <Editor member={editing} pt={pt} close={reset} check={check} />}
    </div>
  );
}

function Editor({
  member,
  pt,
  close,
  check,
}: {
  member: Member;
  pt: boolean;
  close: (saved?: boolean) => void;
  check: () => void;
}) {
  const t = pt ? copy.pt : copy.en;
  const [status, setStatus] = useState<'saving' | 'failed' | 'conflict'>();
  const [administrator, setAdmin] = useState(member.access.administrator);
  const [roles, setRoles] = useState<Record<string, Role | ''>>(() =>
    Object.fromEntries(
      zones.map((z) => [z.id, member.access.applications.find((entry) => entry.app === z.id)?.role ?? '']),
    ),
  );
  const saving = status === 'saving';
  async function save() {
    if (saving || status === 'conflict') return;
    setStatus('saving');
    const applications = zones.flatMap(({ id }) => {
      const role = roles[id];
      return role ? [{ app: id, role }] : [];
    });
    try {
      const { response } = await api.POST(path, {
        params: mutation,
        body: { userId: member.userId, access: { administrator, applications, revision: member.access.revision } },
      });
      if (response.status === 204) return close(true);
      if (response.status === 401 || response.status === 403) check();
      setStatus(response.status === 409 ? 'conflict' : 'failed');
    } catch {
      setStatus('failed');
    }
  }
  return (
    <Dialog
      title={t.edit + ' · ' + member.displayName}
      onDismiss={() => {
        if (!saving) close();
      }}
    >
      <form
        className="member-form"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <small>{member.userId}</small>
        <Select
          label={t.portal}
          hint={t.hint}
          disabled={saving}
          value={administrator ? 'admin' : 'member'}
          onChange={(event) => setAdmin(event.target.value === 'admin')}
        >
          <option value="member">{t.member}</option>
          <option value="admin">{t.admin}</option>
        </Select>
        <div>
          <h2>{t.title}</h2>
          <p>{t.roles}</p>
        </div>
        {zones.map((zone) => (
          <Select
            key={zone.id}
            label={pt ? zone.pt : zone.en}
            value={roles[zone.id]}
            disabled={saving}
            onChange={(event) => setRoles({ ...roles, [zone.id]: event.target.value as Role | '' })}
          >
            <option value="">{t.none}</option>
            <option value="viewer">{t.viewer}</option>
            <option value="operator">{t.operator}</option>
          </Select>
        ))}
        {status && !saving && <p role="alert">{t[status]}</p>}
        <div className="member-actions">
          <Button type="button" disabled={saving} variant="ghost" onClick={() => close()}>
            {t.cancel}
          </Button>
          <Button type="submit" disabled={saving || status === 'conflict'}>
            {saving ? t.saving : t.save}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
