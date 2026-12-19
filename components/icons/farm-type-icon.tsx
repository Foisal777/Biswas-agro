import {
  Apple,
  Bird,
  Fish,
  Leaf,
  Map as MapIcon,
  Milk,
  type LucideIcon,
} from "lucide-react";

const FARM_ICONS: Record<string, LucideIcon> = {
  all: MapIcon,
  vegetables: Leaf,
  dairy: Milk,
  poultry: Bird,
  fish: Fish,
  fruits: Apple,
  leaf: Leaf,
  milk: Milk,
  bird: Bird,
  apple: Apple,
  "🥬": Leaf,
  "🐄": Milk,
  "🐓": Bird,
  "🐟": Fish,
  "🥭": Apple,
};

export function FarmTypeIcon({
  type,
  className = "h-5 w-5",
  strokeWidth = 1.75,
}: {
  type?: string | null;
  className?: string;
  strokeWidth?: number;
}) {
  const Icon = (type ? FARM_ICONS[type.trim()] : undefined) ?? Leaf;
  return <Icon className={className} strokeWidth={strokeWidth} aria-hidden />;
}
