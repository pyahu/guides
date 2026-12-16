def current($type; $generation):
  any(.conditions[]?;
    .type == $type and .status == "True" and .observedGeneration == $generation);

.metadata.generation as $gen
| any(.status.parents[]?;
    .controllerName == $controller and
    (.parentRef.group // "gateway.networking.k8s.io") == "gateway.networking.k8s.io" and
    (.parentRef.kind // "Gateway") == "Gateway" and
    .parentRef.namespace == "platform-system" and
    .parentRef.name == "public-gateway" and
    .parentRef.sectionName == "http" and
    current("Accepted"; $gen) and current("ResolvedRefs"; $gen))
