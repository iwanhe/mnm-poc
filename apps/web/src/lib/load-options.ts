import 'server-only';
import type { components } from '@mbms/api-client';
import { optionOf } from '@/features/master-data/types';
import type { serverApi } from './server-api';

type LocationType = components['schemas']['LocationType'];
type TaxKind = components['schemas']['TaxKind'];
type Api = Awaited<ReturnType<typeof serverApi>>;

/** Kode alasan beserta aturannya, untuk form barang masuk dan keluar. */
export const loadReasons = (api: Api) =>
  loadAll((page) => api.GET('/api/v1/reason-codes', firstHundred(page)));

/** Baris PR yang belum dipesan, dibatasi ke `ids` yang dipilih user. */
export async function loadOpenLines(api: Api, ids: string[]) {
  const lines = await loadAll((page) =>
    api.GET('/api/v1/purchase-orders/open-lines', { params: { query: { page, pageSize: 100 } } }),
  );
  return lines.filter(({ id }) => ids.includes(id));
}

const firstHundred = (page: number) => ({
  params: { query: { active: true, page, pageSize: 100 } },
});

/** Pilihan aktif untuk form dan filter. Semua halaman diambil, bukan hanya 100 yang pertama. */
export const loadOptions = {
  uoms: async (api: Api) =>
    (await loadAll((page) => api.GET('/api/v1/uoms', firstHundred(page)))).map(optionOf),

  accounts: async (api: Api) =>
    (await loadAll((page) => api.GET('/api/v1/accounts', firstHundred(page)))).map(optionOf),

  reasonCodes: async (api: Api) =>
    (await loadAll((page) => api.GET('/api/v1/reason-codes', firstHundred(page)))).map(optionOf),

  itemCategories: async (api: Api) =>
    (await loadAll((page) => api.GET('/api/v1/item-categories', firstHundred(page))))
      .map(({ id, code, name, itemType }) => ({
        value: id,
        label: `${itemType.code}.${code} - ${name}`,
      }))
      .sort((a, b) => a.label.localeCompare(b.label)),

  customers: async (api: Api) =>
    (await loadAll((page) => api.GET('/api/v1/customers', firstHundred(page)))).map(optionOf),

  /** Mesin aktif beserta BU-nya, supaya form hanya menawarkan mesin di BU yang sama. */
  workCenters: async (api: Api, businessUnitId?: string) =>
    (
      await loadAll((page) =>
        api.GET('/api/v1/work-centers', {
          params: {
            query: { active: true, page, pageSize: 100, ...(businessUnitId && { businessUnitId }) },
          },
        }),
      )
    ).map((center) => ({ ...optionOf(center), businessUnitId: center.businessUnit.id })),

  paymentTerms: async (api: Api) =>
    (await loadAll((page) => api.GET('/api/v1/payment-terms', firstHundred(page)))).map(optionOf),

  vendors: async (api: Api) =>
    (await loadAll((page) => api.GET('/api/v1/vendors', firstHundred(page)))).map(optionOf),

  departments: async (api: Api) =>
    (await loadAll((page) => api.GET('/api/v1/departments', firstHundred(page)))).map(optionOf),

  locations: async (api: Api) =>
    (await loadAll((page) => api.GET('/api/v1/locations', firstHundred(page)))).map(optionOf),

  /**
   * Lokasi, atau bin bila lokasinya memakai bin. Nilainya `lokasi/bin`; baca dengan `placeOf`.
   */
  places: async (
    api: Api,
    filter: { warehouseId?: string; type?: LocationType } = {},
    exclude: LocationType[] = [],
  ) => {
    const [locations, bins] = await Promise.all([
      loadAll((page) =>
        api.GET('/api/v1/locations', {
          params: { query: { active: true, page, pageSize: 100, ...filter } },
        }),
      ),
      loadAll((page) => api.GET('/api/v1/bins', firstHundred(page))),
    ]);
    const chosen = locations.filter(({ type }) => !exclude.includes(type));
    return chosen.flatMap(({ id, code, name, binControl }) =>
      binControl
        ? bins
            .filter(({ location }) => location.id === id)
            .map((bin) => ({ value: `${id}/${bin.id}`, label: `${code} / ${bin.code} - ${name}` }))
        : [{ value: `${id}/`, label: `${code} - ${name}` }],
    );
  },

  /** Lokasi untuk barang yang sedang dikerjakan vendor. */
  vendorLocations: async (api: Api, warehouseId: string) =>
    (
      await loadAll((page) =>
        api.GET('/api/v1/locations', {
          params: { query: { active: true, page, pageSize: 100, warehouseId, type: 'SUBCON' } },
        }),
      )
    ).map(optionOf),

  /** Lokasi staging yang punya kode IO, karena nomor Job memuatnya. */
  productionLocations: async (api: Api, businessUnitId?: string) => {
    const [locations, warehouses] = await Promise.all([
      loadAll((page) =>
        api.GET('/api/v1/locations', {
          params: { query: { active: true, page, pageSize: 100, type: 'WIP_STAGING' } },
        }),
      ),
      loadAll((page) =>
        api.GET('/api/v1/warehouses', {
          params: { query: { page, pageSize: 100, ...(businessUnitId && { businessUnitId }) } },
        }),
      ),
    ]);
    return locations
      .filter(({ ioCode, warehouse }) => ioCode && warehouses.some(({ id }) => id === warehouse.id))
      .map(optionOf);
  },

  warehouses: async (api: Api) =>
    (await loadAll((page) => api.GET('/api/v1/warehouses', firstHundred(page)))).map(optionOf),

  /** Departemen tempat user ini boleh mengajukan. */
  myDepartments: async (api: Api) => {
    const { data } = await api.GET('/api/v1/departments/mine');
    if (!data) throw new Error('Gagal memuat departemen');
    return data.map(optionOf);
  },

  taxRates: async (api: Api, kind: TaxKind) =>
    (
      await loadAll((page) =>
        api.GET('/api/v1/tax-rates', {
          params: { query: { active: true, page, pageSize: 100, kind } },
        }),
      )
    ).map(optionOf),

  bankAccounts: async (api: Api) =>
    (await loadAll((page) => api.GET('/api/v1/bank-accounts', firstHundred(page)))).map(optionOf),

  expenseAccounts: async (api: Api) =>
    (
      await loadAll((page) =>
        api.GET('/api/v1/accounts', {
          params: { query: { active: true, page, pageSize: 100, type: 'EXPENSE' } },
        }),
      )
    ).map(optionOf),

  /** BU yang boleh dibaca user. */
  businessUnits: async (api: Api) => {
    const { data } = await api.GET('/api/v1/business-units/readable');
    if (!data) throw new Error('Gagal memuat Business Unit');
    return data.map(optionOf);
  },
};

async function loadAll<T>(
  load: (page: number) => Promise<{ data?: { items: T[]; total: number } }>,
): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; ; page++) {
    const { data } = await load(page);
    if (!data) throw new Error('Gagal memuat pilihan form');
    items.push(...data.items);
    if (items.length >= data.total || data.items.length === 0) return items;
  }
}
