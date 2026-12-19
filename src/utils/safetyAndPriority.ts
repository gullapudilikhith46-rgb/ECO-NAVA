import type {
  FoodCategory,
  FoodListing,
  FoodSafetyRule,
  WasteType,
} from '../types/econova.ts';

export const MANDATORY_SAFETY_CHECKLIST: [string, string, string] = [
  'Properly sealed/covered in clean food-grade containers',
  'No visible signs of spoilage, discoloration, or unusual odor',
  'Freshly prepared/stored within the preset safe time window',
];

export const FOOD_SAFETY_RULES: Record<FoodCategory, FoodSafetyRule> = {
  'cooked-meals': {
    category: 'cooked-meals',
    label: 'Cooked Meals',
    maxSafeHours: 4,
    storageRule:
      'Preset 4-hour safe consumption window from preparation; sealed in clean food-grade trays.',
    checklist: MANDATORY_SAFETY_CHECKLIST,
    defaultUnit: 'meals',
    mealsPerKg: 2.2,
    kgPerMeal: 0.45,
  },
  'fresh-produce': {
    category: 'fresh-produce',
    label: 'Fresh Produce',
    maxSafeHours: 24,
    storageRule:
      'Preset 24-hour safe distribution window; sorted clean produce free of bruising or rot.',
    checklist: MANDATORY_SAFETY_CHECKLIST,
    defaultUnit: 'kg',
    mealsPerKg: 2.5,
    kgPerMeal: 0.4,
  },
  'baked-goods': {
    category: 'baked-goods',
    label: 'Baked Goods',
    maxSafeHours: 36,
    storageRule:
      'Preset 36-hour safe window for dry breads and pastries kept in clean, covered dry storage.',
    checklist: MANDATORY_SAFETY_CHECKLIST,
    defaultUnit: 'kg',
    mealsPerKg: 3,
    kgPerMeal: 0.33,
  },
  'packaged-items': {
    category: 'packaged-items',
    label: 'Packaged Items',
    maxSafeHours: 72,
    storageRule:
      'Preset 72-hour priority pickup window for factory-sealed shelf-stable goods ahead of best-by date.',
    checklist: MANDATORY_SAFETY_CHECKLIST,
    defaultUnit: 'kg',
    mealsPerKg: 2.8,
    kgPerMeal: 0.36,
  },
};

export const WASTE_TYPE_YIELD_RATES: Record<
  WasteType,
  { m3PerKg: number; co2FactorPerKg: number; description: string }
> = {
  'Vegetable Peels & Trimmings': {
    m3PerKg: 0.11,
    co2FactorPerKg: 0.32,
    description: 'High-moisture produce trimmings and prep scraps',
  },
  'Mixed Organic': {
    m3PerKg: 0.12,
    co2FactorPerKg: 0.35,
    description: 'Balanced kitchen & supermarket organic feedstock',
  },
  'Expired Cooked Food': {
    m3PerKg: 0.14,
    co2FactorPerKg: 0.41,
    description: 'Energy-dense cooked dishes rerouted past safe window',
  },
  'Bakery Waste': {
    m3PerKg: 0.15,
    co2FactorPerKg: 0.44,
    description: 'Carbohydrate-rich bread, dough, and grain residues',
  },
};

export function mapFoodCategoryToWasteType(category: FoodCategory): WasteType {
  switch (category) {
    case 'cooked-meals':
      return 'Expired Cooked Food';
    case 'baked-goods':
      return 'Bakery Waste';
    case 'fresh-produce':
      return 'Vegetable Peels & Trimmings';
    default:
      return 'Mixed Organic';
  }
}

export type PriorityTier = 'expired' | 'urgent' | 'high-quantity' | 'safe';

export interface ListingPriorityInfo {
  remainingMinutes: number;
  remainingLabel: string;
  urgencyBadge: string;
  quantityBadge: string | null;
  tier: PriorityTier;
  priorityScore: number;
  isExpired: boolean;
}

export function evaluateListingPriority(
  listing: FoodListing,
  nowMs: number
): ListingPriorityInfo {
  const diffMs = listing.expiresAtMs - nowMs;
  const remainingMinutes = Math.max(0, Math.round(diffMs / 60000));
  const isExpired = diffMs <= 0;

  let remainingLabel = 'Safe window elapsed';
  if (!isExpired) {
    const hours = Math.floor(remainingMinutes / 60);
    const mins = remainingMinutes % 60;
    if (hours > 0) {
      remainingLabel = `${hours}h ${mins.toString().padStart(2, '0')}m left`;
    } else {
      remainingLabel = `${mins}m left`;
    }
  }

  let urgencyBadge = 'Safe Window Active';
  let tier: PriorityTier = 'safe';
  let urgencyScore = 50;

  if (isExpired) {
    urgencyBadge = 'Expired – Reroute to Biogas';
    tier = 'expired';
    urgencyScore = 1500;
  } else if (remainingMinutes <= 120) {
    urgencyBadge = 'Urgent – < 2 hrs left';
    tier = 'urgent';
    urgencyScore = 1000 - remainingMinutes;
  } else if (remainingMinutes <= 360) {
    urgencyBadge = 'Urgent – < 6 hrs left';
    tier = 'urgent';
    urgencyScore = 600 - remainingMinutes;
  }

  const isHighQuantity = listing.estimatedMeals >= 40;
  const quantityBadge = isHighQuantity ? 'High Quantity' : null;
  if (tier === 'safe' && isHighQuantity) {
    tier = 'high-quantity';
  }

  const quantityScore = Math.min(300, listing.estimatedMeals * 2);
  const activeBonus =
    listing.status === 'Listed' ? 500 : listing.status === 'Matched' ? 200 : 0;

  return {
    remainingMinutes,
    remainingLabel,
    urgencyBadge,
    quantityBadge,
    tier,
    priorityScore: activeBonus + urgencyScore + quantityScore,
    isExpired,
  };
}

export function exportRecordsToCsv<T extends Record<string, string | number>>(
  rows: T[],
  headers: { key: keyof T; label: string }[],
  filename: string
): void {
  const escapeCell = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const csvLines = [
    headers.map((h) => escapeCell(h.label)).join(','),
    ...rows.map((row) => headers.map((h) => escapeCell(row[h.key])).join(',')),
  ];

  const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
