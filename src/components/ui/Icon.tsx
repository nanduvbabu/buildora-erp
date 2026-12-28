import { AlarmClock, ArrowRight, BarChart3, Bell, Briefcase, CalendarDays, Check, CheckCircle2, ClipboardList, Download, FileText, Folder, FolderOpen, Hash, History, Home, Hourglass, KeyRound, Lock, Mail, MapPin, Mic, Moon, Paperclip, Pencil, RotateCw, Save, Send, Settings, ShieldOff, Sparkles, Star, Trash2, TrendingDown, TriangleAlert, User, Users, Wallet, X, XCircle, Zap, Building2 } from 'lucide-react';

const ICONS = { alarm: AlarmClock, arrow: ArrowRight, chart: BarChart3, bell: Bell, briefcase: Briefcase, calendar: CalendarDays, check: Check, done: CheckCircle2, list: ClipboardList, download: Download, file: FileText, folder: Folder, open: FolderOpen, hash: Hash, history: History, home: Home, wait: Hourglass, key: KeyRound, lock: Lock, mail: Mail, pin: MapPin, mic: Mic, moon: Moon, clip: Paperclip, edit: Pencil, rerun: RotateCw, save: Save, send: Send, settings: Settings, ban: ShieldOff, ai: Sparkles, star: Star, trash: Trash2, down: TrendingDown, warn: TriangleAlert, user: User, users: Users, money: Wallet, close: X, no: XCircle, bulk: Zap, site: Building2 };
export type IconName = keyof typeof ICONS;

/** One icon set for the whole app. The text beside it carries the meaning, so screen readers skip it. */
export function Icon({ n, size = 15 }: { n: IconName; size?: number }) {
  const C = ICONS[n];
  return <C size={size} strokeWidth={1.9} aria-hidden style={{ flex: 'none', verticalAlign: '-2px', display: 'inline-block' }} />;
}
