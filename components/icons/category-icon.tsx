import {
  Apple,
  Beef,
  Droplets,
  Egg,
  Fish,
  Leaf,
  Milk,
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
  sprout: Wheat,
  agri: Wheat,
  "krishi-upokoron": Wheat,
  "🌱": Wheat,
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
  const t = icon?.trim();
  if (t && (t[0] === "/" || t.startsWith("http"))) {
    // eslint-disable-next-line @next/next/no-img-element -- tiny uploaded logo/icon asset in mixed UI slots
    return <img src={t} alt="" className={className + " rounded object-cover"} />;
  }
  const Icon = (t && CATEGORY_ICONS[t]) || (slug && CATEGORY_ICONS[slug.trim()]) || Leaf;
  return <Icon className={className} strokeWidth={strokeWidth} aria-hidden />;
}
