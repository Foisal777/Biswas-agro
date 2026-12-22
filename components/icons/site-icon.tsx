import {
  Award,
  CircleCheck,
  FlaskConical,
  Handshake,
  Home,
  Inbox,
  Package,
  RotateCcw,
  Sunrise,
  Truck,
  Wheat,
  type LucideIcon,
} from "lucide-react";

const SITE_ICONS: Record<string, LucideIcon> = {
  inbox: Inbox,
  package: Package,
  truck: Truck,
  "circle-check": CircleCheck,
  sprout: Wheat,
  wheat: Wheat,
  award: Award,
  "rotate-ccw": RotateCcw,
  sunrise: Sunrise,
  "flask-conical": FlaskConical,
  home: Home,
  handshake: Handshake,
};

export function SiteIcon({
  name,
  className = "h-5 w-5",
  strokeWidth = 1.75,
}: {
  name?: string | null;
  className?: string;
  strokeWidth?: number;
}) {
  const Icon = (name ? SITE_ICONS[name.trim()] : undefined) ?? Wheat;
  return <Icon className={className} strokeWidth={strokeWidth} aria-hidden />;
}
