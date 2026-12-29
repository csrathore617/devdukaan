import { handleRestaurantApi } from '../../../../server/restaurant-api.js';

export default function handler(req, res) {
  const id = req.query.id || new URL(req.url, 'http://localhost').pathname.split('/').pop();
  return handleRestaurantApi(req, res, 'restaurant', `admin/users/${id}`);
}
