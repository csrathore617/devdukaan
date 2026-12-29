import { Buffer } from 'node:buffer';
import { handleRestaurantApi } from '../../server/restaurant-api.js';

export async function handler(event) {
  const headers = Object.fromEntries(
    Object.entries(event.headers || {}).map(([name, value]) => [name.toLowerCase(), value]),
  );
  const body = event.isBase64Encoded
    ? Buffer.from(event.body || '', 'base64').toString('utf8')
    : event.body;
  const req = {
    method: event.httpMethod,
    headers,
    body,
    query: {},
  };
  const res = {
    statusCode: 200,
    headers: {},
    body: '',
    status(statusCode) {
      this.statusCode = statusCode;
      return this;
    },
    setHeader(name, value) {
      this.headers[name] = value;
    },
    end(body = '') {
      this.body = body;
    },
  };
  const path = event.queryStringParameters?.path || '';
  const namespace = event.queryStringParameters?.namespace === 'admin' ? 'admin' : 'restaurant';

  await handleRestaurantApi(req, res, namespace, path);
  return {
    statusCode: res.statusCode,
    headers: res.headers,
    body: res.body,
  };
}
