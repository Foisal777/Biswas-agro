import {
  Apple,
  Beef,
  Droplets,
  Egg,
  Fish,
  Leaf,
  Milk,
  Sprout,
  Wheat,
  type LucideIcon,
} from "lucide-react";

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  leaf: Leaf,
  vegetables: Leaf,
  shakshobji: Leaf,
  "🥬": Leaf,
  "🌿": Leaf,
  apple: Apple,
  fruits: Apple,
  folmul: Apple,
  "🥭": Apple,
  egg: Egg,
  eggs: Egg,
  "deshi-dim": Egg,
  "🥚": Egg,
  beef: Beef,
  meat: Beef,
  mangsho: Beef,
  "🥩": Beef,
  fish: Fish,
  mach: Fish,
  "🐟": Fish,
  milk: Milk,
  dairy: Milk,
  "dudh-dudhgiyo": Milk,
  "🥛": Milk,
  wheat: Wheat,
  staples: Wheat,
  "chal-dal-mosla": Wheat,
  "🌾": Wheat,
  droplets: Droplets,
  honey: Droplets,
  "modhu-organic": Droplets,
  "🍯": Droplets,
  sprout: Sprout,
  agri: Sprout,
  "krishi-upokoron": Sprout,
  "🌱": Sprout,
};

export function CategoryIcon({
  icon,
  slug,
  className = "h-5 w-5",
  strokeWidth = 1.75,
}: {
  icon?: string | null;
  slug?: string | null;
  className?: string;
  strokeWidth?: number;
}) {
  const Icon =
    (icon ? CATEGORY_ICONS[icon.trim()] : undefined) ??
    (slug ? CATEGORY_ICONS[slug.trim()] : undefined) ??
    Leaf;
  return <Icon className={className} strokeWidth={strokeWidth} aria-hidden />;
}
