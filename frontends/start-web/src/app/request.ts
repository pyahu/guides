// The options of one service; in a monorepo each vertical picks its own (monorepo guide, ADR 0004), the Pyahu CLI
// always starts the local dependencies (ADR 0007), and Kustomize and GitHub Actions deliver it (ADR 0010).
const SINGLE_ONLY = ['package', 'architecture', 'database', 'frontend', 'api', 'local', 'deploy', 'ci'];

// What the service is asked for, from the form's values: a monorepo leaves out the options of one service, one
// service leaves out the verticals.
export function requestOf(values: Record<string, string>) {
  const monorepo = values.layout === 'monorepo';
  return Object.fromEntries(
    Object.entries(values).filter(([id, value]) => {
      if (id === 'webVerticals') return monorepo && !!value;
      return monorepo ? !SINGLE_ONLY.includes(id) : id !== 'verticals';
    }),
  );
}
