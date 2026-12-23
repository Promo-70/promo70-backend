# Asistente de repuestos (SE-02)

El módulo `src/assistant/` orquesta las consultas libres al asistente. La inferencia, los embeddings (EmbeddingGemma, 768 dimensiones) y el índice HNSW son del equipo IA. El backend los consume a través de `AssistantGateway`.

## Contrato del gateway

`query({ text, vehicle?, locale, signal })` devuelve:

- `status`: ANSWER, CLARIFY o ABSTAIN;
- `interpretation`;
- `clarification`, opcional;
- `candidates`: una lista de `{ productPublicId, confidence (0 a 1), chunks: [{ knowledgeChunkPublicId, page, section }] }`.

Por defecto se usa `NullAssistantGateway`, que siempre responde "no disponible", así que toda consulta termina en contingencia hasta que IA entregue su implementación. Para conectarla, se cambia el provider `ASSISTANT_GATEWAY` en `assistant.module.ts`.

Por confirmar con el Líder IA:
- la forma exacta de la respuesta y la escala de la confianza;
- el modelo y la versión de los embeddings;
- si las fuentes retiradas se filtran en la consulta vectorial (el backend las vuelve a revisar de todos modos);
- si se agrega un estado propio para la contingencia en lugar de ABSTAIN.

## Reglas

- **Texto:** obligatorio, hasta 1000 caracteres. El vehículo es opcional: `carId` o texto. El canal es WEB por defecto.
- **Verificación de candidatos:** se descarta el candidato cuyo Product no está activo, y también el que no cita al menos un KnowledgeChunk activo de una TechnicalSource activa y sin `retired_at`. Las citas que no cumplen se quitan.
- **Umbrales** (constantes en `assistant.rules.ts`; por confirmar con negocio si pasan a SystemParameter):
  - Se toma la mayor confianza de los candidatos que quedan.
  - Menos de 0,50: ABSTAIN, con el mensaje de que no hay información documentada suficiente.
  - De 0,50 a 0,70: ANSWER con `lowConfidence` y un aviso.
  - Más de 0,70: ANSWER.
  - Se devuelven hasta 5 candidatos, de mayor a menor confianza.
- **CLARIFY:** devuelve la pregunta y ninguna pieza.
- **Sugerencias:** los candidatos tienen `suggestion = true` y no traen compatibilidad confirmada. Solo pasan a cotización con `confirmAssistantCandidate`, que guarda `chosen_product_id`.
- **Contingencia:**
  - El límite son 10 s; al vencer, la llamada se cancela con `AbortController`.
  - Si vence o falla, la respuesta es `fallback = true`, sugiere `searchByCode` y `searchByVehicle`, y se guarda ABSTAIN con `interpretation = { reason: 'TIMEOUT' | 'UNAVAILABLE' }`.
  - Nunca se devuelve un error técnico.
- **Registro:** cada consulta se guarda en AssistantQuery con `user_id` (nulo para visitantes), canal, `input_type = 'TEXT'`, texto, interpretación, estado, candidatos con sus fuentes, `trace_id` y `response_ms`. No se llama a la auditoría: la tabla es el registro.
- **Confirmación:**
  - Solo se acepta un candidato de esa consulta.
  - Solo puede confirmar el dueño: si la consulta es de un cliente, ese cliente; si es de un visitante, quien tenga el `queryId`.
  - Repetir la confirmación no falla.
  - Elegir otro repuesto después responde `CONFLICT` (por confirmar con negocio si se permite cambiar).
- **Acceso y CRUD:** `askAssistant` y `confirmAssistantCandidate` son públicas y leen el usuario si llega token. `assistantQueries` exige `assistant.query.read` (GERENTE, CATALOGO). Se quitó el CRUD genérico de AssistantQuery.

## Consultas de procedimientos internos (TH-01)

`askProcedureAssistant` usa otro método del mismo gateway, `queryProcedures`, para que la lista de documentos permitidos no sea opcional:

`queryProcedures({ text, allowedProcedureDocumentIds, locale, signal })`

- `allowedProcedureDocumentIds` es obligatoria: los `publicId` de los ProcedureDocument vigentes que el usuario puede ver según sus roles (o todos los vigentes si tiene `procedures.document.manage`). Si no hay ninguno, el backend responde ABSTAIN sin llamar al gateway.
- La búsqueda de partes (SE-02) sigue con `query` y no recibe esta lista.

La respuesta trae `status`, `interpretation`, `answer`, `citations: [{ knowledgeChunkPublicId, page, section }]` y `appliedProcedureDocumentIds`, el eco de los documentos a los que IA restringió de verdad la búsqueda.

El backend devuelve el texto de `answer` solo si se cumple todo esto; si falla algo, responde ABSTAIN sin texto ni citas:

- `status` es ANSWER y hay al menos una cita;
- **todas** las citas pasan la revalidación: KnowledgeChunk activo de un documento vigente y permitido. Basta una cita rechazada para descartar la respuesta completa, porque el texto pudo armarse también con ese fragmento;
- `appliedProcedureDocumentIds` llega y está contenido en la lista enviada. Si falta, no hay forma de saber si IA respetó la lista.

Cada caso se guarda en AssistantQuery con el estado final y solo las citas válidas. Si el gateway falla o pasa de 10 s, la respuesta es FALLBACK.

Por confirmar con el Líder IA: que `queryProcedures` aplique la lista en la consulta vectorial y devuelva `appliedProcedureDocumentIds`. Mientras no lo haga, toda consulta de procedimientos terminará en ABSTAIN.

**CRUD genérico de KnowledgeChunk:** se quitó (`knowledgeChunks`, `knowledgeChunk`, `updateKnowledgeChunk`, `deleteKnowledgeChunk`). Los fragmentos los escriben solo la ingesta de fuentes técnicas (SE-04) y la indexación de procedimientos (TH-02), y los de procedimientos no deben leerse sin el filtro por rol.
