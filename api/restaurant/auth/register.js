import { handleRestaurantApi } from '../../../server/restaurant-api.js';

export default function handler(req, res) {
  return handleRestaurantApi(req, res, 'restaurant', 'auth/register');
}
