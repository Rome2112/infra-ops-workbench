const STORAGE_KEY = 'infra-ops-workbench.state.v1';
export const CATEGORIES = Object.freeze(['network', 'identity', 'compute', 'storage', 'messaging']);
export const STATES = Object.freeze(['operational', 'degraded', 'maintenance', 'outage']);
export const STATE_LABELS = Object.freeze({ operational: 'Operational', degraded: 'Degraded', maintenance: 'Maintenance', outage: 'Outage' });

const ago = (hours) => new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
const DEFAULT_STATE = {
  schemaVersion: 1,
  services: [
    { id: 'svc-edge', name: 'Global Edge Network', slug: 'global-edge-network', category: 'network', state: 'operational', description: 'Anycast routing, edge caching, and global traffic management.', updatedAt: ago(0.4) },
    { id: 'svc-iam', name: 'Identity & Access', slug: 'identity-access', category: 'identity', state: 'operational', description: 'Workforce SSO, customer authentication, and access policies.', updatedAt: ago(1.3) },
    { id: 'svc-api', name: 'Core API Gateway', slug: 'core-api-gateway', category: 'network', state: 'degraded', description: 'Public API ingress, rate limiting, and regional request routing.', updatedAt: ago(0.35) },
    { id: 'svc-compute', name: 'US-East Compute Cluster', slug: 'us-east-compute-cluster', category: 'compute', state: 'maintenance', description: 'Primary Kubernetes and virtual machine capacity in us-east-1.', updatedAt: ago(1.1) },
    { id: 'svc-postgres', name: 'Customer Data Platform', slug: 'customer-data-platform', category: 'storage', state: 'operational', description: 'Managed PostgreSQL clusters and read replicas.', updatedAt: ago(4.6) },
    { id: 'svc-kafka', name: 'Event Streaming Bus', slug: 'event-streaming-bus', category: 'messaging', state: 'operational', description: 'Multi-region Kafka event transport and durable queues.', updatedAt: ago(7.2) },
    { id: 'svc-object', name: 'Object Storage', slug: 'object-storage', category: 'storage', state: 'operational', description: 'Encrypted object storage, lifecycle policies, and backups.', updatedAt: ago(11) },
    { id: 'svc-dns', name: 'DNS & Service Discovery', slug: 'dns-service-discovery', category: 'network', state: 'operational', description: 'Authoritative DNS, private zones, and internal service discovery.', updatedAt: ago(18) },
    { id: 'svc-observe', name: 'Observability Stack', slug: 'observability-stack', category: 'compute', state: 'outage', description: 'Metrics, logs, traces, and alert delivery platform.', updatedAt: ago(0.8) },
    { id: 'svc-notify', name: 'Notification Delivery', slug: 'notification-delivery', category: 'messaging', state: 'operational', description: 'Email, SMS, and webhook notification dispatch.', updatedAt: ago(22) },
  ],
  incidents: [
    { id: 'evt-01', serviceId: 'svc-api', serviceName: 'Core API Gateway', previousState: 'operational', newState: 'degraded', rootCause: 'Elevated request latency across two US availability zones; traffic shifted to healthy capacity.', timestamp: ago(0.35) },
    { id: 'evt-02', serviceId: 'svc-observe', serviceName: 'Observability Stack', previousState: 'degraded', newState: 'outage', rootCause: 'Ingest coordinator unavailable after a storage volume failure. On-call response engaged.', timestamp: ago(0.8) },
    { id: 'evt-03', serviceId: 'svc-compute', serviceName: 'US-East Compute Cluster', previousState: 'operational', newState: 'maintenance', rootCause: 'Scheduled kernel and hypervisor upgrades; workloads are draining to adjacent zones.', timestamp: ago(1.1) },
    { id: 'evt-04', serviceId: 'svc-api', serviceName: 'Core API Gateway', previousState: 'operational', newState: 'degraded', rootCause: 'Transient TLS negotiation errors detected at the edge; mitigated by route failover.', timestamp: ago(29) },
    { id: 'evt-05', serviceId: 'svc-postgres', serviceName: 'Customer Data Platform', previousState: 'degraded', newState: 'operational', rootCause: 'Replica lag cleared after the batch workload completed; replication is current.', timestamp: ago(42) },
    { id: 'evt-06', serviceId: 'svc-kafka', serviceName: 'Event Streaming Bus', previousState: 'maintenance', newState: 'operational', rootCause: 'Broker rolling restart completed and all consumer groups have caught up.', timestamp: ago(66) },
    { id: 'evt-07', serviceId: 'svc-edge', serviceName: 'Global Edge Network', previousState: 'degraded', newState: 'operational', rootCause: 'Provider route convergence completed; packet loss returned to baseline.', timestamp: ago(91) },
  ],
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function normalizeService(service) {
  if (!service || typeof service !== 'object') return null;
  const name = typeof service.name === 'string' ? service.name.trim() : '';
  const slug = typeof service.slug === 'string' ? service.slug.trim().toLowerCase() : '';
  if (!service.id || !name || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return null;
  if (!CATEGORIES.includes(service.category) || !STATES.includes(service.state)) return null;
  return {
    id: String(service.id), name: name.slice(0, 100), slug: slug.slice(0, 100),
    category: service.category, state: service.state,
    description: typeof service.description === 'string' ? service.description.slice(0, 500) : '',
    updatedAt: validDate(service.updatedAt) ? service.updatedAt : new Date().toISOString(),
  };
}

function normalizeIncident(event) {
  if (!event || typeof event !== 'object' || !event.id || !event.serviceId || !event.serviceName) return null;
  if (!STATES.includes(event.previousState) || !STATES.includes(event.newState) || !validDate(event.timestamp)) return null;
  return {
    id: String(event.id), serviceId: String(event.serviceId), serviceName: String(event.serviceName).slice(0, 100),
    previousState: event.previousState, newState: event.newState,
    rootCause: typeof event.rootCause === 'string' ? event.rootCause.slice(0, 500) : '', timestamp: event.timestamp,
  };
}

function validDate(value) {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function validateState(candidate) {
  if (!candidate || typeof candidate !== 'object' || !Array.isArray(candidate.services) || !Array.isArray(candidate.incidents)) {
    throw new Error('The JSON must contain services and incidents arrays.');
  }
  const services = candidate.services.map(normalizeService);
  if (services.some((service) => !service)) throw new Error('One or more services have invalid fields or unsupported category/state values.');
  const ids = new Set();
  const slugs = new Set();
  for (const service of services) {
    if (ids.has(service.id)) throw new Error(`Duplicate service ID: ${service.id}`);
    if (slugs.has(service.slug)) throw new Error(`Duplicate service identifier: ${service.slug}`);
    ids.add(service.id);
    slugs.add(service.slug);
  }
  const incidents = candidate.incidents.map(normalizeIncident);
  if (incidents.some((event) => !event)) throw new Error('One or more incident entries have invalid fields.');
  return { schemaVersion: 1, services, incidents };
}

function write(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    throw new Error(`Unable to save local data: ${error.message}`);
  }
}

function read() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed.schemaVersion !== 1) return null;
    return validateState(parsed);
  } catch (error) {
    console.warn('InfraOps stored data was invalid; loading demo defaults.', error);
    return null;
  }
}

export function loadState() {
  const saved = read();
  if (saved) return saved;
  const defaults = clone(DEFAULT_STATE);
  write(defaults);
  return defaults;
}

export function getDefaultState() {
  return clone(DEFAULT_STATE);
}

export function resetState() {
  const defaults = clone(DEFAULT_STATE);
  write(defaults);
  return defaults;
}

export function saveState(state) {
  const validated = validateState(state);
  write(validated);
  return validated;
}

export function createService(values) {
  const state = loadState();
  const service = normalizeService({ ...values, id: values.id || makeId('svc'), updatedAt: new Date().toISOString() });
  if (!service) throw new Error('Service details are incomplete or invalid.');
  if (state.services.some((item) => item.slug === service.slug || item.id === service.id)) throw new Error('A service with this identifier already exists.');
  state.services.push(service);
  write(state);
  return service;
}

export function updateService(id, values) {
  const state = loadState();
  const service = state.services.find((item) => item.id === id);
  if (!service) throw new Error('Service not found. Refresh the page and try again.');
  const next = normalizeService({ ...service, ...values, id, updatedAt: new Date().toISOString() });
  if (!next) throw new Error('Service details are incomplete or invalid.');
  if (state.services.some((item) => item.id !== id && item.slug === next.slug)) throw new Error('A service with this identifier already exists.');
  const previousState = service.state;
  Object.assign(service, next);
  if (previousState !== next.state) {
    state.incidents.unshift({
      id: makeId('evt'), serviceId: service.id, serviceName: service.name,
      previousState, newState: next.state,
      rootCause: typeof values.rootCause === 'string' && values.rootCause.trim()
        ? values.rootCause.trim().slice(0, 500)
        : `State changed from ${previousState} to ${next.state}. No root-cause note provided.`,
      timestamp: new Date().toISOString(),
    });
  }
  write(state);
  return { service, stateChanged: previousState !== next.state };
}

export function deleteService(id) {
  const state = loadState();
  const index = state.services.findIndex((item) => item.id === id);
  if (index < 0) throw new Error('Service not found.');
  const [removed] = state.services.splice(index, 1);
  write(state);
  return removed;
}

export function importState(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('The selected file is not valid JSON.');
  }
  const validated = validateState(parsed);
  write(validated);
  return validated;
}

export function exportState() {
  return JSON.stringify({ ...loadState(), exportedAt: new Date().toISOString() }, null, 2);
}

function makeId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}
