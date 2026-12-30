const baseUrl = process.env.STAGING_BASE_URL?.trim();
if (!baseUrl) {
  throw new Error('STAGING_BASE_URL must point to the HTTPS staging API origin.');
}

const base = new URL(baseUrl);
if (base.protocol !== 'https:') {
  throw new Error('Staging smoke tests require an HTTPS base URL.');
}

async function checkJson(path: string) {
  const response = await fetch(new URL(path, base), { signal: AbortSignal.timeout(5_000) });
  if (!response.ok) throw new Error(`${path} returned HTTP ${response.status}.`);
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) throw new Error(`${path} did not return JSON.`);
  return await response.json() as Record<string, unknown>;
}

const health = await checkJson('/api/health');
if (health.status !== 'ok') throw new Error('Staging API health check did not report ok.');

const backendMetadata = await checkJson('/api/health/database');
if (backendMetadata.backend !== 'cloud_firestore' || backendMetadata.authVerification !== 'firebase_admin_id_token') {
  throw new Error('Staging backend metadata does not match the expected Firebase configuration.');
}

if (process.env.REQUIRE_SHARED_UPLOAD_CONCURRENCY === 'true' && health.uploadConcurrency !== 'shared_redis') {
  throw new Error('Shared Redis upload concurrency is required but staging reports instance-local protection.');
}

console.log(JSON.stringify({
  status: 'passed',
  api: 'ok',
  backendMetadata: 'ok',
  uploadConcurrency: health.uploadConcurrency === 'shared_redis' ? 'shared_redis' : 'instance_local',
}));
