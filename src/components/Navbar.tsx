import React, { useState } from 'react';
import {
  Award,
  BarChart3,
  Brain,
  Building2,
  CalendarPlus,
  ChevronDown,
  Languages,
  Layers,
  Leaf,
  LogIn,
  LogOut,
  Menu,
  MessageSquareWarning,
  Moon,
  PhoneCall,
  ScanLine,
  Shield,
  SlidersHorizontal,
  Sun,
  Truck,
  User,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { ROLE_DISPLAY_NAMES, useAuth } from '../contexts/AuthContext';
import { useLocale } from '../contexts/LocaleContext';
import { NavTab, UserRole } from '../types/econova';
import { PWAInstallButton } from './PWAInstallButton';

interface NavbarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  role: UserRole;
  onChangeRole: (role: UserRole) => void;
  notificationSlot?: React.ReactNode;
  onOpenProfile?: () => void;
  onOpenAccessibility?: () => void;
  onOpenVoiceStudio?: () => void;
}

const NAV_ITEMS: { id: NavTab; labelKey: Parameters<ReturnType<typeof useLocale>['t']>[0] }[] = [
  { id: 'overview', labelKey: 'overview' },
  { id: 'food-donation', labelKey: 'food-donation' },
  { id: 'demand-forecast', labelKey: 'demand-forecast' },
  { id: 'waste-to-biogas', labelKey: 'waste-to-biogas' },
  { id: 'tracking-map', labelKey: 'tracking-map' },
  { id: 'donation-records', labelKey: 'donation-records' },
  { id: 'ai-hub', labelKey: 'ai-hub' },
];

const PLATFORM_ITEMS: {
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles?: UserRole[];
}[] = [
  { id: 'v42-hub', label: 'v4.2 Circular & Roles Hub', icon: Layers },
  { id: 'ngo-portal', label: 'NGO Receiver Portal', icon: Building2 },
  { id: 'waste-scanner', label: 'AI Waste Scanner', icon: ScanLine },
  { id: 'intelligence-center', label: 'AI Intelligence Center', icon: Brain },
  { id: 'next-gen-hub', label: 'Next-Gen Smart Hub', icon: Layers },
  { id: 'smart-booking', label: 'Smart Booking', icon: CalendarPlus },
  { id: 'ecopoints', label: 'EcoPoints & Rewards', icon: Award },
  { id: 'impact-calculator', label: 'Impact Calculator', icon: BarChart3 },
  { id: 'complaints', label: 'Complaints & Support', icon: MessageSquareWarning },
  { id: 'driver-dashboard', label: 'Driver Portal', icon: Truck, roles: ['biogas-operator', 'admin'] },
  { id: 'admin-dashboard', label: 'Admin Dashboard', icon: Shield, roles: ['admin'] },
];

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  onSelectTab,
  role,
  onChangeRole,
  notificationSlot,
  onOpenProfile,
  onOpenAccessibility,
  onOpenVoiceStudio,
}) => {
  const { user, isAuthenticated, openAuthView, logout } = useAuth();
  const { language, toggleLocale, darkMode, toggleDarkMode, t } = useLocale();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [platformOpen, setPlatformOpen] = useState(false);

  const isAdminUser = user?.role === 'admin';
  const visiblePlatformItems = PLATFORM_ITEMS.filter(
    (item) => !item.roles || (user && item.roles.includes(user.role))
  );
  const isPlatformActive = PLATFORM_ITEMS.some((i) => i.id === activeTab);

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-[#E2E8F0] no-print">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3 xl:gap-5">
        {/* Zone 1: EcoNova logo */}
        <button
          type="button"
          onClick={() => onSelectTab('overview')}
          className="inline-flex items-baseline gap-2 whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332] rounded-md px-1 cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5 font-display text-xl font-bold tracking-tight text-[#1B4332]">
            <Leaf className="w-4 h-4 text-[#2D6A4F]" />
            <span>EcoNova</span>
          </span>
          <span className="hidden xl:inline-block text-[11px] font-medium text-[#475569] bg-[#D8F3DC]/60 px-2 py-0.5 rounded-md">
            by team econova
          </span>
        </button>

        {/* Zone 2: Single-line navigation links */}
        <nav
          aria-label="Primary navigation"
          className="hidden lg:flex items-center gap-3.5 xl:gap-5 text-sm font-medium"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative py-5 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332] rounded-sm ${
                  isActive
                    ? 'text-[#0F172A] font-semibold'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {t(item.labelKey)}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className={`absolute inset-x-0 bottom-0 h-0.5 transition-all ${
                      item.id === 'waste-to-biogas' ? 'bg-[#D97706]' : 'bg-[#1B4332]'
                    }`}
                  />
                )}
              </button>
            );
          })}

          <div className="relative">
            <button
              type="button"
              onClick={() => setPlatformOpen((o) => !o)}
              onBlur={() => window.setTimeout(() => setPlatformOpen(false), 180)}
              className={`relative inline-flex items-center gap-1 py-5 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332] rounded-sm ${
                isPlatformActive ? 'text-[#1B4332] font-semibold' : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <span>Platform</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${platformOpen ? 'rotate-180' : ''}`} />
              {isPlatformActive && (
                <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 bg-[#1B4332]" />
              )}
            </button>
            {platformOpen && (
              <div className="absolute right-0 top-full mt-1 w-56 rounded-xl border border-[#E2E8F0] bg-white py-1.5 shadow-lg z-50">
                {visiblePlatformItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        onSelectTab(item.id);
                        setPlatformOpen(false);
                      }}
                      className={`w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#D8F3DC]/70 text-[#1B4332] font-semibold'
                          : 'text-[#334155] hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </nav>

        {/* Zone 3: Language, Dark Mode, PWA Install, Notifications & Auth Controls */}
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton />

          {onOpenVoiceStudio && (
            <button
              type="button"
              onClick={onOpenVoiceStudio}
              title="Multilingual AI Voice Calling"
              aria-label="Open AI Voice Calling Studio"
              className="p-2 rounded-xl border border-[#D4E4D8] bg-[#F2F8F3] hover:bg-[#146B45] hover:text-white text-[#146B45] cursor-pointer transition-colors"
            >
              <PhoneCall className="w-4 h-4" />
            </button>
          )}

          {onOpenAccessibility && (
            <button
              type="button"
              onClick={onOpenAccessibility}
              title="Accessibility & 5-language settings"
              aria-label="Open accessibility preferences"
              className="p-2 rounded-xl border border-[#D4E4D8] bg-[#F2F8F3] hover:bg-[#EAF3EC] text-[#202B25] cursor-pointer"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={toggleLocale}
            title="Cycle language (EN / TE / HI / TA / KN)"
            className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[#D4E4D8] bg-[#F2F8F3] hover:bg-[#EAF3EC] text-[11px] font-semibold text-[#202B25] cursor-pointer whitespace-nowrap"
          >
            <Languages className="w-3.5 h-3.5 text-[#146B45]" />
            <span>{language.toUpperCase()}</span>
          </button>

          <button
            type="button"
            onClick={toggleDarkMode}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            title={darkMode ? 'Light mode' : 'Dark mode'}
            className="p-2 rounded-xl border border-[#D4E4D8] bg-[#F2F8F3] hover:bg-[#EAF3EC] text-[#202B25] cursor-pointer"
          >
            {darkMode ? <Sun className="w-4 h-4 text-amber-500" /> : <Moon className="w-4 h-4" />}
          </button>

          {notificationSlot}

          {isAuthenticated && user ? (
            <div className="hidden lg:flex items-center gap-2 shrink-0">
              {isAdminUser ? (
                <>
                  <label htmlFor="role-switcher" className="sr-only">
                    Switch active workspace role preview
                  </label>
                  <select
                    id="role-switcher"
                    value={role}
                    onChange={(e) => onChangeRole(e.target.value as UserRole)}
                    className="text-xs font-medium text-[#0F172A] bg-slate-100 hover:bg-slate-200/75 border border-[#E2E8F0] rounded-xl px-2.5 py-2 cursor-pointer transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
                  >
                    <option value="donor">Role: Donor</option>
                    <option value="receiver">Role: NGO Receiver</option>
                    <option value="biogas-operator">Role: Biogas Operator</option>
                    <option value="admin">Role: Admin</option>
                  </select>
                </>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#D8F3DC]/60 border border-[#2D6A4F]/25 text-xs font-semibold text-[#1B4332] whitespace-nowrap">
                  <UserCheck className="w-3.5 h-3.5" />
                  <span className="max-w-[110px] truncate">{user.fullName}</span>
                  <span className="text-[10px] font-medium opacity-80">
                    ({ROLE_DISPLAY_NAMES[user.role].split(' ')[0]})
                  </span>
                </span>
              )}

              {onOpenProfile && (
                <button
                  type="button"
                  onClick={onOpenProfile}
                  title="Profile & preferences"
                  aria-label="Profile & preferences"
                  className="p-2 rounded-xl border border-[#E2E8F0] bg-slate-50 hover:bg-slate-100 text-[#0F172A] cursor-pointer"
                >
                  <User className="w-4 h-4 text-[#1B4332]" />
                </button>
              )}

              <button
                type="button"
                onClick={() => void logout()}
                title="Sign out"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E2E8F0] hover:bg-red-50 hover:text-red-700 hover:border-red-200 text-xs font-semibold text-[#475569] transition-colors cursor-pointer whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{t('signOut')}</span>
              </button>
            </div>
          ) : (
            <div className="hidden lg:flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => openAuthView('login')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E2E8F0] hover:bg-slate-50 text-xs font-semibold text-[#0F172A] cursor-pointer whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>{t('signIn')}</span>
              </button>
              <button
                type="button"
                onClick={() => openAuthView('register')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1B4332] hover:bg-[#2D6A4F] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{t('signUp')}</span>
              </button>
            </div>
          )}

          {/* Mobile Menu Trigger */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={mobileMenuOpen}
            aria-label="Toggle navigation menu"
            className="lg:hidden p-2 rounded-xl text-[#475569] hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-t border-[#E2E8F0] bg-white px-4 py-4 space-y-3">
          <nav className="flex flex-col space-y-1">
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelectTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`text-left px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-[#D8F3DC] text-[#1B4332] font-semibold'
                      : 'text-[#475569] hover:bg-slate-100'
                  }`}
                >
                  {t(item.labelKey)}
                </button>
              );
            })}
            <div className="pt-2 mt-2 border-t border-[#E2E8F0] space-y-1">
              <p className="px-3 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                Smart Waste Platform
              </p>
              {visiblePlatformItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 text-left px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                      isActive
                        ? 'bg-[#D8F3DC] text-[#1B4332] font-semibold'
                        : 'text-[#475569] hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
              {isAuthenticated && onOpenProfile && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenProfile();
                  }}
                  className="w-full flex items-center gap-2.5 text-left px-3 py-2.5 rounded-xl text-sm font-medium text-[#475569] hover:bg-slate-100"
                >
                  <User className="w-4 h-4 shrink-0" />
                  <span>Profile &amp; Preferences</span>
                </button>
              )}
            </div>
          </nav>

          <div className="flex items-center gap-2 pt-2 border-t border-[#E2E8F0]">
            <button
              type="button"
              onClick={toggleLocale}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#D4E4D8] text-xs font-semibold text-[#202B25]"
            >
              <Languages className="w-3.5 h-3.5 text-[#146B45]" />
              <span>Lang: {language.toUpperCase()}</span>
            </button>
          </div>

          {isAuthenticated && user ? (
            <div className="pt-2 border-t border-[#E2E8F0] space-y-2.5">
              {isAdminUser ? (
                <div>
                  <label
                    htmlFor="mobile-role-switcher"
                    className="block text-xs font-medium text-[#475569] mb-1.5"
                  >
                    Admin Role Preview
                  </label>
                  <select
                    id="mobile-role-switcher"
                    value={role}
                    onChange={(e) => onChangeRole(e.target.value as UserRole)}
                    className="w-full text-sm font-medium text-[#0F172A] bg-slate-100 border border-[#E2E8F0] rounded-xl px-3 py-2.5"
                  >
                    <option value="donor">Donor</option>
                    <option value="receiver">NGO Receiver</option>
                    <option value="biogas-operator">Biogas Operator</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
              ) : (
                <p className="text-xs font-medium text-[#1B4332]">
                  Signed in as <strong>{user.fullName}</strong> ({ROLE_DISPLAY_NAMES[user.role]})
                </p>
              )}

              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  void logout();
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border border-red-200 text-red-700 text-xs font-semibold"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{t('signOut')}</span>
              </button>
            </div>
          ) : (
            <div className="pt-2 border-t border-[#E2E8F0] grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  openAuthView('login');
                }}
                className="px-3 py-2.5 rounded-xl border border-[#E2E8F0] text-xs font-semibold text-[#0F172A]"
              >
                {t('signIn')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  openAuthView('register');
                }}
                className="px-3 py-2.5 rounded-xl bg-[#1B4332] text-white text-xs font-semibold"
              >
                {t('signUp')}
              </button>
            </div>
          )}
        </div>
      )}
    </header>
  );
};
