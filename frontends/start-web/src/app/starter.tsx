'use client';

import { Button, Checkbox } from '@pyahu/react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import type { components } from '@/api/schema';
import { preview, type PreviewResult } from './actions';
import { requestOf } from './request';
import { type Change, Explorer } from './explorer';

type Field = components['schemas']['Field'];
type BaselineInfo = components['schemas']['BaselineInfo'];
type Preview = components['schemas']['Preview'];
type FieldError = components['schemas']['FieldError'];

const LABELS: Record<string, string> = {
  name: 'Name',
  group: 'Group',
  package: 'Package',
  description: 'Description',
  architecture: 'Architecture',
  database: 'Database',
  auth: 'Authentication',
  frontend: 'Frontend',
  api: 'APIs',
  local: 'Local stack',
  deploy: 'Manifests',
  ci: 'CI',
  layout: 'Layout',
  verticals: 'Verticals',
};

// The form the vertical rows belong to, which does not exist: their values reach the request through the hidden list.
const EDITOR = 'vertical-editor';

// A monorepo to start from: two verticals in different styles, one with a database, one also serving REST.
const FIRST_VERTICALS = 'orders:hexagonal:postgres:grpc+rest,billing:ddd-layered:none:grpc';

// What a service or a vertical serves: gRPC by default, REST beside it for callers outside the platform (gRPC
// services guide, step 1). It serves at least one.
const APIS = [
  { id: 'grpc', title: 'gRPC' },
  { id: 'rest', title: 'REST' },
];

type VerticalRow = { name: string; architecture: string; database: string; api: string[] };

function parseVerticals(list: string): VerticalRow[] {
  return list
    .split(',')
    .filter((entry) => entry.length > 0)
    .map((entry) => {
      const [name = '', architecture = 'hexagonal', database = 'none', api = 'grpc'] = entry.split(':');
      // A query string turns an unescaped + into a space.
      return { name, architecture, database, api: api.split(/[+ ]/).filter((a) => a.length > 0) };
    });
}

function joinVerticals(rows: VerticalRow[]) {
  return rows
    .map((r) => `${r.name}:${r.architecture}:${r.database}:${APIS.filter((a) => r.api.includes(a.id)).map((a) => a.id).join('+')}`)
    .join(',');
}

// Name and group shape every path; package and description are rarely changed, so they wait under More.
const MAIN = ['name', 'group'];
const FIRST_FILE = 'README.md';
const SETTLE_MS = 350;
const UNAVAILABLE = 'The generator is unavailable. Try again in a moment.';

function label(field: Field) {
  return LABELS[field.id] ?? field.id;
}

// The form posts to /starter.zip, so it downloads the zip even before this script runs. With the script, the files
// follow every change and a rejected field shows next to its input instead of as JSON.
export function Starter({
  fields,
  baseline,
  initial,
  first,
}: {
  fields: Field[];
  baseline: BaselineInfo;
  initial: Record<string, string>;
  first: PreviewResult;
}) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<FieldError[]>('errors' in first ? first.errors : []);
  const [notice, setNotice] = useState<string | undefined>('unavailable' in first ? UNAVAILABLE : undefined);
  const [files, setFiles] = useState<Preview | undefined>('preview' in first ? first.preview : undefined);
  const [changes, setChanges] = useState<ReadonlyMap<string, Change>>(new Map());
  const [selected, setSelected] = useState<string | undefined>(() => firstFile(files));
  const [updating, setUpdating] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [pane, setPane] = useState<'options' | 'files'>('options');
  const [shared, setShared] = useState(false);
  const asked = useRef(0);
  const touched = useRef(false);
  const shown = useRef(files);
  const [mod, setMod] = useState('Ctrl');

  const monorepo = values.layout === 'monorepo';
  const request = requestOf(values);
  const visible = fields.filter((f) => f.id in request && f.id !== 'verticals' && f.id !== 'webVerticals');
  // The APIs are boxes among the options, not a text field.
  const text = visible.filter((f) => !f.choices?.length && f.id !== 'api');
  const apis = (values.api || 'grpc').split(/[+ ]/).filter((a) => a.length > 0);
  const main = text.filter((f) => MAIN.includes(f.id));
  const more = text.filter((f) => !MAIN.includes(f.id));
  // The layout decides which other options there are, so it comes first.
  const choices = visible
    .filter((f) => f.choices?.length)
    .sort((a, b) => Number(b.id === 'layout') - Number(a.id === 'layout'));
  const byId = (id: string) => fields.find((f) => f.id === id);
  const derivedPackage = `${values.group || 'com.example'}.${(values.name || 'demo').replaceAll('-', '')}`;
  const differs = fields.flatMap(({ id, defaultValue }) => {
    const value = values[id];
    return id in request && value && value !== defaultValue ? [{ id, value }] : [];
  });
  const rows = parseVerticals(values.verticals ?? '');
  const webNames = (values.webVerticals ?? '').split(',').filter(Boolean);
  const [webRows, setWebRows] = useState(() => rows.map((row) => webNames.includes(row.name)));

  function updateRows(nextRows: VerticalRow[], selected: boolean[]) {
    touched.current = true;
    setWebRows(selected);
    const webVerticals = nextRows.filter((_, i) => selected[i]).map((row) => row.name).join(',');
    setValues((v) => ({
      ...v,
      verticals: joinVerticals(nextRows),
      ...(byId('webVerticals') ? { webVerticals } : {}),
      ...(selected.some(Boolean) ? { auth: 'oidc' } : {}),
    }));
  }

  // Every change asks for the files again once typing settles; an older answer that arrives late is dropped.
  useEffect(() => {
    if (!touched.current) {
      return;
    }
    const query = new URLSearchParams(differs.map((f) => [f.id, f.value]));
    window.history.replaceState(null, '', query.size ? `?${query}` : window.location.pathname);
    const ask = ++asked.current;
    setUpdating(true);
    const timer = setTimeout(async () => {
      const result = await preview(requestOf(values)).catch((): PreviewResult => ({ unavailable: true }));
      if (ask !== asked.current) {
        return;
      }
      setUpdating(false);
      if ('preview' in result) {
        setErrors([]);
        setNotice(undefined);
        setChanges(compare(shown.current, result.preview));
        shown.current = result.preview;
        setFiles(result.preview);
        setSelected((path) => (result.preview.files.some((f) => f.path === path) ? path : firstFile(result.preview)));
      } else if ('errors' in result) {
        setErrors(result.errors);
      } else {
        setNotice(UNAVAILABLE);
      }
    }, SETTLE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values]);

  function change(id: string, value: string) {
    touched.current = true;
    const clearWeb = id === 'auth' && value !== 'oidc';
    if (clearWeb) setWebRows([]);
    setValues((v) => {
      const next = { ...v, [id]: value };
      if (clearWeb && 'webVerticals' in next) next.webVerticals = '';
      // A monorepo needs a vertical to show anything; start from two.
      if (id === 'layout' && value === 'monorepo' && !next.verticals) {
        next.verticals = FIRST_VERTICALS;
      }
      return next;
    });
  }

  function changeVertical(index: number, part: Partial<VerticalRow>) {
    updateRows(rows.map((row, i) => (i === index ? { ...row, ...part } : row)), webRows);
  }

  function rejected(id: string) {
    return errors.filter((e) => e.field === id).map((e) => e.message);
  }

  async function generate(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    setGenerating(true);
    setNotice(undefined);
    try {
      const response = await fetch('/starter.zip', { method: 'POST', body: new URLSearchParams(requestOf(values)) });
      if (response.ok) {
        const disposition = response.headers.get('content-disposition') ?? '';
        const name = /filename="?([^";]+)"?/.exec(disposition)?.[1] ?? 'project.zip';
        save(await response.blob(), name);
        return;
      }
      const problem = await response.json().catch(() => undefined);
      if (problem?.errors?.length) {
        setErrors(problem.errors);
        setPane('options');
      } else {
        setNotice(problem?.detail ?? 'The project could not be generated. Try again.');
      }
    } catch {
      setNotice(UNAVAILABLE);
    } finally {
      setGenerating(false);
    }
  }

  // Ctrl or Cmd with Enter generates from anywhere on the page.
  useEffect(() => {
    if (/Mac|iP/.test(navigator.platform)) {
      setMod('⌘');
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        document.querySelector<HTMLFormElement>('#starter')?.requestSubmit();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  async function share() {
    await navigator.clipboard.writeText(window.location.href);
    setShared(true);
    setTimeout(() => setShared(false), 1500);
  }

  // The same request from a terminal, with only the values that differ from the defaults.
  const command = [
    'curl https://start.pyahu.io/starter.zip',
    ...differs.map((f) => `-d ${f.id}=${quote(f.value)}`),
    `-o ${values.name || 'demo'}.zip`,
  ].join(' ');

  const input = (field: Field) => (
    <div key={field.id} className="text">
      <label htmlFor={field.id}>{label(field)}</label>
      <input
        id={field.id}
        name={field.id}
        value={values[field.id] ?? ''}
        placeholder={field.id === 'package' ? derivedPackage : undefined}
        maxLength={field.maxLength}
        autoComplete="off"
        spellCheck={false}
        aria-invalid={rejected(field.id).length > 0}
        aria-describedby={`${field.id}-hint`}
        onChange={(e) => change(field.id, e.target.value)}
      />
      <small id={`${field.id}-hint`}>{rejected(field.id).join('; ') || field.description}</small>
    </div>
  );

  return (
    <div className="workspace" data-pane={pane}>
      <div className="tabs" role="tablist" aria-label="View">
        <button type="button" role="tab" aria-selected={pane === 'options'} onClick={() => setPane('options')}>
          Options
        </button>
        <button type="button" role="tab" aria-selected={pane === 'files'} onClick={() => setPane('files')}>
          Files{files && <span className="count">{files.files.length}</span>}
        </button>
      </div>

      <form id="starter" className="options" action="/starter.zip" method="post" onSubmit={generate} noValidate>
        <div className="intro">
          <h1>{monorepo ? 'Generate a platform' : 'Generate a service'}</h1>
          <p className="lead">
            {monorepo
              ? 'Spring Boot verticals in one Gradle build that keeps them apart, with build-logic, contracts, images and CI, as the '
              : 'Spring Boot with build, contract, telemetry, image, manifests and CI, as the '}
            <a href={monorepo ? 'https://initializer.pyahu.io/guides/monorepo/' : 'https://initializer.pyahu.io/guides/'}>
              {monorepo ? 'monorepo guide' : 'guides'}
            </a>{' '}
            do it.
          </p>
        </div>

        <fieldset className="project">
          <legend>Project</legend>
          <div className="pair">{main.map(input)}</div>
          <details open={more.some((f) => rejected(f.id).length > 0 || values[f.id] !== (f.defaultValue ?? '')) || undefined}>
            <summary>
              <span>More</span>
              {!monorepo && (
                <span className="derived">
                  package <code>{values.package || derivedPackage}</code>
                </span>
              )}
            </summary>
            <div className="more">{more.map(input)}</div>
          </details>
        </fieldset>

        <fieldset className="choices">
          <legend>Options</legend>
          {choices.map((field) => (
            <div key={field.id} className="choice-row">
              <span className="choice-label" id={`${field.id}-label`}>
                {label(field)}
              </span>
              <div className="segments" role="radiogroup" aria-labelledby={`${field.id}-label`}>
                {field.choices?.map((choice) => (
                  <label key={choice.id} className="segment">
                    <input
                      type="radio"
                      name={field.id}
                      value={choice.id}
                      checked={values[field.id] === choice.id}
                      onChange={() => change(field.id, choice.id)}
                    />
                    <span>{choice.title}</span>
                  </label>
                ))}
              </div>
              <small>
                {rejected(field.id).join('; ') || field.description}
                {field.id === 'frontend' && values.frontend === 'nextjs' && (
                  <> Includes standalone CSS from the <a href="https://design.pyahu.io/docs/#install-the-packages">Pyahu Design System</a>.</>
                )}
              </small>
            </div>
          ))}
          {'api' in request && (
            <div className="choice-row">
              <span className="choice-label" id="api-label">
                {LABELS.api}
              </span>
              {/* Only the hidden value is sent, as grpc, rest or grpc+rest; the boxes belong to no form. */}
              <input type="hidden" name="api" value={apis.join('+')} />
              <div className="segments" role="group" aria-labelledby="api-label">
                {APIS.map((api) => (
                  <label key={api.id} className="segment">
                    <input
                      type="checkbox"
                      form={EDITOR}
                      value={api.id}
                      checked={apis.includes(api.id)}
                      disabled={apis.length === 1 && apis.includes(api.id)}
                      onChange={(e) =>
                        change(
                          'api',
                          APIS.filter((a) => (a.id === api.id ? e.target.checked : apis.includes(a.id)))
                            .map((a) => a.id)
                            .join('+'),
                        )
                      }
                    />
                    <span>{api.title}</span>
                  </label>
                ))}
              </div>
              <small>{rejected('api').join('; ') || byId('api')?.description}</small>
            </div>
          )}
        </fieldset>

        {monorepo && (
          <fieldset className="verticals">
            <legend>Verticals</legend>
            {/* Only the hidden list is sent; the row controls belong to no form, so a post without the script works. */}
            <input type="hidden" name="verticals" value={values.verticals ?? ''} />
            {byId('webVerticals') && (
              <>
                <input type="hidden" name="webVerticals" value={values.webVerticals ?? ''} />
                <small>
                  Select Next.js to add a shared portal with the{' '}
                  <a href="https://design.pyahu.io/docs/#build-a-portal">Pyahu Design System</a>.
                  This enables OpenID Connect. Turning it off removes the web apps.
                </small>
                {rejected('webVerticals').length > 0 && (
                  <div role="alert">
                    {rejected('webVerticals').join('; ')}{' '}
                    <button className="icon-button" type="button" onClick={() => updateRows(rows, [])}>Clear web apps</button>
                  </div>
                )}
              </>
            )}
            {rows.map((row, index) => (
              <div key={index} className="vertical-row" role="group" aria-label={`Vertical ${index + 1}`}>
                <div className="text">
                  <label htmlFor={`vertical-${index}`}>Name</label>
                  <input
                    id={`vertical-${index}`}
                    form={EDITOR}
                    value={row.name}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => changeVertical(index, { name: e.target.value })}
                  />
                </div>
                {(['architecture', 'database'] as const).map((id) => (
                  <div key={id} className="segments" role="radiogroup" aria-label={`${label(byId(id)!)} of vertical ${index + 1}`}>
                    {byId(id)?.choices?.map((choice) => (
                      <label key={choice.id} className="segment">
                        <input
                          type="radio"
                          form={EDITOR}
                          name={`vertical-${index}-${id}`}
                          value={choice.id}
                          checked={row[id] === choice.id}
                          onChange={() => changeVertical(index, { [id]: choice.id })}
                        />
                        <span>{choice.title}</span>
                      </label>
                    ))}
                  </div>
                ))}
                <div className="segments" role="group" aria-label="APIs it serves">
                  {APIS.map((api) => (
                    <label key={api.id} className="segment">
                      <input
                        type="checkbox"
                        form={EDITOR}
                        name={`vertical-${index}-api`}
                        value={api.id}
                        checked={row.api.includes(api.id)}
                        disabled={row.api.length === 1 && row.api.includes(api.id)}
                        onChange={(e) =>
                          changeVertical(index, {
                            api: e.target.checked ? [...row.api, api.id] : row.api.filter((a) => a !== api.id),
                          })
                        }
                      />
                      <span>{api.title}</span>
                    </label>
                  ))}
                </div>
                <div className="vertical-actions">
                  {byId('webVerticals') && (
                    <Checkbox
                      label="Next.js"
                      form={EDITOR}
                      checked={!!webRows[index]}
                      onChange={(e) => updateRows(rows, rows.map((_, i) => i === index ? e.target.checked : !!webRows[i]))}
                    />
                  )}
                  <button
                    type="button"
                    className="icon-button"
                    disabled={rows.length === 1}
                    onClick={() => updateRows(rows.filter((_, i) => i !== index), webRows.filter((_, i) => i !== index))}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
            <Button
              type="button"
              variant="secondary"
              onClick={() =>
                updateRows([...rows, { name: `vertical${rows.length + 1}`, architecture: 'hexagonal', database: 'none', api: ['grpc'] }], webRows)
              }
            >
              Add a vertical
            </Button>
            <small>{rejected('verticals').join('; ') || byId('verticals')?.description}</small>
          </fieldset>
        )}

        <details className="terminal">
          <summary>From a terminal</summary>
          <div className="command">
            <pre>
              <code>{command}</code>
            </pre>
            <button type="button" className="icon-button" onClick={() => navigator.clipboard.writeText(command)}>
              Copy
            </button>
          </div>
        </details>

        <p className="baseline">
          Baseline <a href={baseline.url}>{baseline.id}</a>: Java {baseline.java}, Spring Boot {baseline.springBoot}.
        </p>
      </form>

      <div className="dock">
        {notice && (
          <p className="notice" role="alert">
            {notice}
          </p>
        )}
        <div className="dock-buttons">
          <Button type="submit" form="starter" className="generate" disabled={generating}>
            {generating ? 'Generating…' : 'Generate'}
            <kbd aria-hidden="true">{mod} ↵</kbd>
          </Button>
          <Button type="button" variant="secondary" onClick={share}>
            {shared ? 'Link copied' : 'Share'}
          </Button>
        </div>
      </div>

      <section className="explore" aria-label="Explore">
        {files ? (
          <Explorer
            preview={files}
            changes={changes}
            selected={selected}
            onSelect={setSelected}
            updating={updating}
          />
        ) : (
          <div className="empty">
            <h2>No files to show</h2>
            <p>{notice ?? 'Fix the options marked in red and the files show here.'}</p>
          </div>
        )}
      </section>
    </div>
  );
}

function firstFile(preview?: Preview) {
  const paths = preview?.files.map((f) => f.path) ?? [];
  return paths.includes(FIRST_FILE) ? FIRST_FILE : paths[0];
}

// What the last change did: files it added and files whose contents moved. A renamed project changes every path,
// which says nothing, so a different root compares as nothing changed.
function compare(before: Preview | undefined, after: Preview): Map<string, Change> {
  const changes = new Map<string, Change>();
  if (!before || before.root !== after.root) {
    return changes;
  }
  const old = new Map(before.files.map((f) => [f.path, f]));
  for (const file of after.files) {
    const was = old.get(file.path);
    if (!was) {
      changes.set(file.path, 'new');
    } else if (was.content !== file.content || was.size !== file.size) {
      changes.set(file.path, 'changed');
    }
  }
  return changes;
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function quote(value: string) {
  return /^[\w.,:/@+-]+$/.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`;
}
