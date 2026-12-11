{{/*
The recommended labels on every object and pod template. Each object adds its own component (api, migration or web);
selectors keep only name, instance and component, never the version (Kubernetes manifests guide, step 3).
*/}}
{{- define "app.labels" -}}
app.kubernetes.io/name: [[name]]
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/part-of: [[name]]
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version }}
{{- end }}

{{/* An image by digest when there is one, else by tag (step 5). */}}
{{- define "app.image" -}}
{{- if .digest -}}
{{ .repository }}@{{ .digest }}
{{- else if .tag -}}
{{ .repository }}:{{ .tag }}
{{- else -}}
{{ .repository }}
{{- end -}}
{{- end }}
