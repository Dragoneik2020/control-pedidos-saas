export interface TenantPanelData {
  tenant: {
    id: string;
    name: string;
    slug: string;
    status: string;
    timezone: string;
    countryCode: string;
    plan: { code: string; name: string };
  };
  role: string;
}

export interface DriveStatus {
  connected: boolean;
  googleEmail: string | null;
  status: string;
  sheet: { spreadsheetId: string; schemaVersion: number; status: string } | null;
}

export interface OrderItem {
  id: string;
  client: string;
  phone: string | null;
  product: string;
  quantity: number;
  amount: number;
  orderDate: string | null;
  deliveryDate: string | null;
  status: string;
  priority: string;
  notes: string | null;
  paid: boolean;
  location: string;
  sheetRow: number;
}

export interface OrdersListResult {
  items: OrderItem[];
  issues: Array<{ code: string; message: string }>;
  nextOrderSeq: number;
}

export interface AgendaDay {
  date: string;
  orders: OrderItem[];
}
