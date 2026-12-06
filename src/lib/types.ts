export type UserRole = 'driver' | 'master';

export type OrderStatus =
  | 'searching'
  | 'scheduled'
  | 'accepted'
  | 'en_route'
  | 'arrived'
  | 'completed'
  | 'cancelled';

export interface ProviderReview {
  author: string;
  rating: number;
  text: string;
  date: string;
  photo?: string | null;
}

export interface RAUser {
  id: string;
  role: UserRole;
  full_name: string;
  phone: string;
  is_verified: boolean;
  has_pass: boolean;
  pro_subscribed: boolean;
  payment_method: string;
  services: string[];
  specialization: string;
  provider_kind: 'tow' | 'master';
  vehicle: string;
  plate: string;
  district: string;
  lat: number;
  lng: number;
  online: boolean;
  rating: number;
  rating_sum?: number;
  orders_count: number;
  reviews: ProviderReview[];
}

export interface BreakdownItem {
  label: string;
  amount: number;
}

export interface RAOrder {
  id: string;
  seq: number;
  driver_id: string | null;
  master_id: string | null;
  status: OrderStatus;
  is_scheduled: boolean;
  is_pro_exclusive: boolean;
  scheduled_date: string | null;
  scheduled_time: string | null;
  service_type: string;
  service_title: string;
  customer_name: string;
  customer_phone: string;
  lat: number;
  lng: number;
  address: string;
  dest_lat: number | null;
  dest_lng: number | null;
  dest_address: string | null;
  car_model: string;
  car_plate: string;
  gearbox: 'auto' | 'manual';
  gearbox_label: string;
  symptoms: string[];
  symptom_labels: string[];
  parts_used: string[];
  comment: string;
  photo_data: string | null;
  payment_method: string;
  total_price: number;
  discount_amount: number;
  breakdown: BreakdownItem[];
  is_out_of_city: boolean;
  tow_distance_km: number;
  eta_min: number;
  initial_eta_min: number;
  initial_distance_km: number;
  remaining_distance_km: number;
  provider_snapshot: Partial<RAUser> | null;
  provider_lat: number | null;
  provider_lng: number | null;
  route_points: [number, number][];
  remaining_route_points: [number, number][];
  progress: number;
  en_route_ts: number | null;
  skipped_by: string[];
  work_done_details: string;
  rating: number | null;
  review_text: string | null;
  review_photo: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface RAMessage {
  id: string;
  channel_type: 'order' | 'consultation';
  channel_id: string;
  sender_id: string | null;
  sender_role: UserRole;
  sender_name: string;
  text: string;
  image_data: string | null;
  is_edited: boolean;
  is_deleted: boolean;
  created_at: string;
  updated_at: string;
}

export interface RANotification {
  id: string;
  user_id: string;
  role: UserRole;
  title: string;
  body: string;
  order_id: string | null;
  is_read: boolean;
  created_at: string;
}

export interface ServiceCenter {
  id: string;
  name: string;
  category: string;
  address: string;
  lat: number;
  lng: number;
  rating: number;
  reviews_count: number;
  hours: string;
  phone: string;
}

export interface EstimateResult {
  service_type: string;
  service_title: string;
  base_price: number;
  options_price: number;
  parts_price: number;
  parts_labels: string[];
  highway_price: number;
  tow_distance_price: number;
  discount_amount: number;
  total_price: number;
  is_out_of_city: boolean;
  tow_distance_km: number;
  eta_min: number;
  nearest_provider_distance_km: number;
  breakdown: BreakdownItem[];
}
