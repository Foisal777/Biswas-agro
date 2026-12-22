import {
  Award,
  CheckCircle2,
  Clock,
  FlaskConical,
  Heart,
  Home,
  Leaf,
  MapPin,
  Package,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Sprout,
  Star,
  Sunrise,
  Target,
  Tractor,
  Truck,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { PageIconKey } from "@/lib/page-content-model";

const ICONS: Record<PageIconKey, LucideIcon> = {
  tractor: Tractor,
  sunrise: Sunrise,
  package: Package,
  flask: FlaskConical,
  snowflake: Snowflake,
  truck: Truck,
  home: Home,
  shield: ShieldCheck,
  award: Award,
  leaf: Leaf,
  heart: Heart,
  users: Users,
  target: Target,
  sprout: Sprout,
  clock: Clock,
  check: CheckCircle2,
  sparkles: Sparkles,
  "map-pin": MapPin,
  star: Star,
};

export function PageIcon({
  name,
  className = "h-5 w-5",
  strokeWidth = 1.75,
}: {
  name: PageIconKey;
  className?: string;
  strokeWidth?: number;
}) {
  const Icon = ICONS[name] ?? Leaf;
  return <Icon className={className} strokeWidth={strokeWidth} aria-hidden />;
}
