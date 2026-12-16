'use client';
import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';
import zones from '@example/session-client/zones';
import { useEffect, useSyncExternalStore } from 'react';
import {
  LayoutGrid,
  Package,
  Receipt,
  ArrowRight,
  House,
  UserRound,
  UsersRound,
  LogOut,
  Moon,
  Sun,
  ShieldCheck,
  ArrowUpRight,
} from 'lucide-react';
import { AppShell, Badge, Breadcrumbs, Button, Card, DataState, KeyValueList, PageHeader } from '@pyahu/react';
import { AppSwitcher, Sidebar, UserMenu, PermissionDenied, SessionExpired } from '@pyahu/react/portal';
import type { components } from '@example/session-client/schema';
import { permits, type routes } from '@example/session-client/policy';
import { useSession } from '@example/session-client';

const labels = {
  en: {
    home: 'Overview',
    profile: 'Account',
    members: 'Users and access',
    none: 'No applications assigned. Ask a portal administrator for access.',
    restricted: 'Ask an administrator for access to this page.',
    viewer: 'Viewer',
    operator: 'Operator',
    account: 'User menu',
    menu: 'Menu',
    portal: 'Portal',
    access: 'Workspace access',
    intro: 'Sign in with your organization to open your workspace.',
    login: 'Sign in with ZITADEL',
    logout: 'Sign out',
    language: 'Português',
    theme: 'Switch theme',
    expired: 'Session expired',
    restart: 'Sign in again to continue.',
    denied: 'Access denied',
    permission: 'Your account does not have access to this workspace.',
    retry: 'Try again',
    unavailable: 'Connection unavailable',
    failed: 'Could not sign in',
    loading: 'Checking your session…',
    leaving: 'Signing out…',
    redirecting: 'Opening ZITADEL…',
    out: 'Signed out',
    local: 'Your portal session has ended. You may still be signed in to ZITADEL.',
    logoutError: 'Sign-out could not be confirmed',
    session: 'Active session',
    provider: 'Identity provider',
    id: 'Local user ID',
    name: 'Display name',
    title: 'Your workspace',
    subtitle: 'Choose an application or manage your account.',
    apps: 'Switch application',
    sample: 'Sample data',
    details: 'View account',
    security: 'Session',
    close: 'End the portal session in all open tabs.',
  },
  pt: {
    home: 'Visão geral',
    profile: 'Conta',
    members: 'Usuários e acessos',
    none: 'Nenhum aplicativo atribuído. Solicite acesso a um administrador do portal.',
    restricted: 'Solicite acesso a esta página a um administrador.',
    viewer: 'Leitor',
    operator: 'Operador',
    account: 'Menu do usuário',
    menu: 'Menu',
    portal: 'Portal',
    access: 'Acesso ao portal',
    intro: 'Entre com a conta da sua organização para acessar o portal.',
    login: 'Entrar com ZITADEL',
    logout: 'Sair',
    language: 'English',
    theme: 'Alternar tema',
    expired: 'Sessão expirada',
    restart: 'Entre novamente para continuar.',
    denied: 'Acesso negado',
    permission: 'Sua conta não tem acesso a este portal.',
    retry: 'Tentar novamente',
    unavailable: 'Conexão indisponível',
    failed: 'Não foi possível entrar',
    loading: 'Verificando sua sessão…',
    leaving: 'Saindo…',
    redirecting: 'Abrindo o ZITADEL…',
    out: 'Você saiu',
    local: 'Sua sessão no portal foi encerrada. Você ainda pode estar conectado ao ZITADEL.',
    logoutError: 'Não foi possível confirmar a saída',
    session: 'Sessão ativa',
    provider: 'Provedor de identidade',
    id: 'ID de usuário local',
    name: 'Nome de exibição',
    title: 'Seu espaço',
    subtitle: 'Escolha um aplicativo ou gerencie sua conta.',
    apps: 'Trocar de aplicativo',
    sample: 'Dados de exemplo',
    details: 'Ver conta',
    security: 'Sessão',
    close: 'Encerre a sessão do portal em todas as abas abertas.',
  },
};
type Path = (typeof routes)[number];
const storageKey = 'portal-appearance';
let fallback: string | undefined;
function preferences() {
  const initial = matchMedia('(prefers-color-scheme: light)').matches ? 'en,light' : 'en,dark';
  try {
    return fallback ?? localStorage.getItem(storageKey) ?? initial;
  } catch {
    return fallback ?? initial;
  }
}
function listen(update: () => void) {
  window.addEventListener('storage', update);
  window.addEventListener('appearance', update);
  return () => {
    window.removeEventListener('storage', update);
    window.removeEventListener('appearance', update);
  };
}
export default function Portal({
  path,
  children,
  sample = false,
}: {
  sample?: boolean;
  path: Path;
  children?: (pt: boolean, check: () => void, session: components['schemas']['Session']) => ReactNode;
}) {
  const { state, signIn, signOut, check } = useSession(path);
  const [language, theme] = useSyncExternalStore(listen, preferences, () => 'en,dark').split(',');
  const pt = language === 'pt',
    light = theme === 'light';
  const t = pt ? labels.pt : labels.en;
  const session = typeof state === 'object' ? state : undefined;
  const managing = path === '/account/access';
  const zone = zones.find((z) => path === z.href || path.startsWith(z.href + '/'));
  const applications = zones
    .filter((zone) => session && permits(session.access, zone.id, 'view'))
    .map((zone) => ({
      id: zone.id,
      href: zone.href,
      label: pt ? zone.pt : zone.en,
      icon: zone.id === 'orders' ? <Package /> : zone.id === 'billing' ? <Receipt /> : <LayoutGrid />,
    }));
  const current = applications.find((app) => path === app.href || path.startsWith(app.href + '/'));
  // Next Link adds the current basePath. Crossing to the portal needs document navigation.
  const HomeLink = zone ? 'a' : Link;
  const denied = managing ? !session?.access.administrator : !!zone && !current;
  const title = denied ? t.denied : (current?.label ?? (path === '/' ? t.home : managing ? t.members : t.profile));
  const role = session?.access.applications.find((entry) => entry.app === current?.id)?.role;
  const links = [
    { href: '/', label: t.home, icon: <House /> },
    ...applications,
    ...(session?.access.administrator ? [{ href: '/account/access', label: t.members, icon: <UsersRound /> }] : []),
    { href: '/account', label: t.profile, icon: <UserRound /> },
  ];
  useEffect(() => {
    document.documentElement.lang = pt ? 'pt-BR' : 'en';
    document.documentElement.dataset.pyTheme = light ? 'light' : 'dark';
    document.title = title + ' · Pyahu';
  }, [pt, light, title]);
  function change(language: boolean, theme: boolean) {
    const value = [language ? 'pt' : 'en', theme ? 'light' : 'dark'].join(',');
    try {
      localStorage.setItem(storageKey, value);
      fallback = undefined;
    } catch {
      fallback = value;
    }
    window.dispatchEvent(new Event('appearance'));
  }
  const login = (
    <Button onClick={signIn}>
      {t.login}
      <ArrowRight />
    </Button>
  );
  const logout = (
    <Button variant="secondary" onClick={signOut}>
      <LogOut />
      {t.logout}
    </Button>
  );
  function panel() {
    switch (state) {
      case 'guest':
      case 'signed-out':
        return (
          <>
            <div className="symbol">
              <ShieldCheck size={26} />
            </div>
            <h1>{state === 'guest' ? t.access : t.out}</h1>
            <p>{state === 'guest' ? t.intro : t.local}</p>
            {login}
          </>
        );
      case 'denied':
        return <PermissionDenied title={t.denied} description={t.permission} action={logout} />;
      case 'expired':
        return <SessionExpired title={t.expired} description={t.restart} action={login} />;
      case 'unavailable':
        return <DataState state="error" title={t.unavailable} action={<Button onClick={check}>{t.retry}</Button>} />;
      case 'failed':
        return <DataState state="error" title={t.failed} action={login} />;
      case 'logout-failed':
        return <DataState state="error" title={t.logoutError} action={logout} />;
      case 'leaving':
      case 'redirecting':
      case 'loading':
        return (
          <DataState
            state="loading"
            title={state === 'leaving' ? t.leaving : state === 'loading' ? t.loading : t.redirecting}
          />
        );
    }
  }
  return (
    <>
      <header>
        <div className="wrap">
          <HomeLink href="/" aria-label={t.portal}>
            <Image src={light ? '/logo-dark.svg' : '/logo.svg'} width={102} height={32} alt="Pyahu" unoptimized />
          </HomeLink>
          <span>{current?.label ?? t.portal}</span>
          <div className="tools">
            {typeof state === 'object' && (
              <AppSwitcher
                label={t.apps}
                trigger={<LayoutGrid />}
                current={current?.href ?? '/'}
                items={[{ href: '/', label: t.portal, icon: <House /> }, ...applications]}
              />
            )}
            <Button variant="ghost" onClick={() => change(!pt, light)}>
              {t.language}
            </Button>
            <Button variant="ghost" aria-label={t.theme} onClick={() => change(pt, !light)}>
              {light ? <Moon /> : <Sun />}
            </Button>
            {typeof state === 'object' && (
              <UserMenu
                label={t.account}
                name={state.displayName}
                actions={[
                  { label: t.profile, icon: <UserRound />, onSelect: () => location.assign('/account') },
                  { label: t.logout, icon: <LogOut />, onSelect: signOut },
                ]}
              />
            )}
          </div>
        </div>
      </header>
      <main className="wrap">
        {typeof state !== 'object' ? (
          <Card className="login">{panel()}</Card>
        ) : (
          <AppShell
            sidebar={<Sidebar label={t.portal} toggleLabel={t.menu} items={links} current={current?.href ?? path} />}
          >
            <Breadcrumbs label={t.portal + ' / ' + title} items={[{ label: t.portal, href: '/' }]} current={title} />
            <PageHeader
              title={path === '/' ? t.title : title}
              description={path === '/' ? t.subtitle : state.displayName}
              actions={
                role && !denied ? (
                  <Badge>
                    {t[role]}
                    {sample ? ' · ' + t.sample : ''}
                  </Badge>
                ) : sample ? (
                  <Badge>{t.sample}</Badge>
                ) : (
                  <Badge tone="positive">{t.session}</Badge>
                )
              }
            />
            {denied ? (
              <PermissionDenied title={t.restricted} />
            ) : children ? (
              <div key={state.userId + ':' + state.access.revision}>{children(pt, check, state)}</div>
            ) : (
              <>
                {path === '/' && (
                  <div className="apps">
                    {applications.length === 0 && <p>{t.none}</p>}
                    {applications.map((app) => (
                      <a key={app.href} href={app.href}>
                        {app.icon}
                        {app.label}
                        <ArrowUpRight />
                      </a>
                    ))}
                  </div>
                )}
                <div className="cards">
                  <Card>
                    {path === '/' ? (
                      <>
                        <UserRound />
                        <h2>{state.displayName}</h2>
                        <Link href="/account">
                          {t.details}
                          <ArrowUpRight />
                        </Link>
                      </>
                    ) : (
                      <KeyValueList
                        items={[
                          { label: t.name, value: state.displayName },
                          { label: t.id, value: state.userId },
                          { label: t.provider, value: 'ZITADEL' },
                        ]}
                      />
                    )}
                  </Card>
                  <Card>
                    <ShieldCheck />
                    <h2>{t.security}</h2>
                    <p>{t.close}</p>
                    {logout}
                  </Card>
                </div>
              </>
            )}
          </AppShell>
        )}
      </main>
    </>
  );
}
