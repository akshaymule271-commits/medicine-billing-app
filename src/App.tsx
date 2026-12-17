import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Barcode,
  Bell,
  CalendarClock,
  ClipboardCheck,
  CreditCard,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircle,
  Moon,
  Package,
  Pill,
  Receipt,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sun,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { Toaster } from 'sonner';
import { apiRequest, hasModuleAccess, registerUnauthorizedHandler, setAuthToken, type AuthUser } from './lib/api';
import { AuthScreen } from './components/AuthScreen';
import { DashboardPage } from './pages/DashboardPage';
import { MedicinesPage } from './pages/MedicinesPage';
import { BillingPage } from './pages/BillingPage';
import { InvoicesPage } from './pages/InvoicesPage';
import { InventoryPage } from './pages/InventoryPage';
import { ExpiryPage } from './pages/ExpiryPage';
import { BarcodePage } from './pages/BarcodePage';
import { PurchasesPage } from './pages/PurchasesPage';
import { CustomersPage, SuppliersPage } from './pages/SuppliersCustomersPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { PrescriptionsPage } from './pages/PrescriptionsPage';
import { ReportsPage } from './pages/ReportsPage';
import { NotificationsPage, SettingsPage, UsersRolesPage, WhatsAppPage } from './pages/AdminModulesPage';

interface NavItem {
  id: string;
  label: string;
  module: string;
  icon: React.ComponentType<{ className?: string }>;
  group: string;
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', module: 'dashboard', icon: LayoutDashboard, group: 'Overview' },
  { id: 'billing', label: 'POS Billing', module: 'billing', icon: Receipt, group: 'Operations' },
  { id: 'invoices', label: 'Invoices & Returns', module: 'billing', icon: FileSpreadsheet, group: 'Operations' },
  { id: 'prescriptions', label: 'Prescriptions', module: 'prescriptions', icon: ClipboardCheck, group: 'Operations' },
  { id: 'medicines', label: 'Medicines', module: 'medicines', icon: Pill, group: 'Catalog & Stock' },
  { id: 'inventory', label: 'Inventory & Batches', module: 'inventory', icon: Package, group: 'Catalog & Stock' },
  { id: 'expiry', label: 'Expiry Tracker', module: 'expiry', icon: CalendarClock, group: 'Catalog & Stock' },
  { id: 'barcodes', label: 'Barcode Center', module: 'barcodes', icon: Barcode, group: 'Catalog & Stock' },
  { id: 'purchases', label: 'Purchases', module: 'purchases', icon: ShoppingBag, group: 'Procurement & Ledger' },
  { id: 'suppliers', label: 'Suppliers', module: 'suppliers', icon: Truck, group: 'Procurement & Ledger' },
  { id: 'customers', label: 'Customers', module: 'customers', icon: Users, group: 'Procurement & Ledger' },
  { id: 'payments', label: 'Payments & Dues', module: 'payments', icon: CreditCard, group: 'Procurement & Ledger' },
  { id: 'reports', label: 'Reports & Analytics', module: 'reports', icon: BarChart3, group: 'Intelligence & Admin' },
  { id: 'whatsapp', label: 'WhatsApp Center', module: 'whatsapp', icon: MessageCircle, group: 'Intelligence & Admin' },
  { id: 'notifications', label: 'Notifications', module: 'notifications', icon: Bell, group: 'Intelligence & Admin' },
  { id: 'users', label: 'Users & Roles', module: 'users', icon: ShieldCheck, group: 'Intelligence & Admin', adminOnly: true },
  { id: 'settings', label: 'Settings & Backup', module: 'settings', icon: Settings, group: 'Intelligence & Admin', adminOnly: true },
];

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activePage, setActivePage] = useState<string>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [pendingBarcode, setPendingBarcode] = useState<string | null>(null);

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('medledger_theme') === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('medledger_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      setUser(null);
      setActivePage('dashboard');
    });
  }, []);

  const refreshUnreadNotifications = async () => {
    if (!user) return;
    try {
      const res = await apiRequest<{ unreadCount: number }>('/api/notifications');
      setUnreadCount(res.unreadCount);
    } catch {
      // ignore background count failure
    }
  };

  useEffect(() => {
    if (user) refreshUnreadNotifications();
  }, [user, activePage]);

  const handleLogout = () => {
    setAuthToken(null);
    setUser(null);
    setActivePage('dashboard');
  };

  if (!user) {
    return (
      <>
        <Toaster position="top-right" richColors theme={darkMode ? 'dark' : 'light'} />
        <AuthScreen
          darkMode={darkMode}
          onToggleDark={() => setDarkMode((d) => !d)}
          onAuthenticated={(u) => {
            setUser(u);
            setActivePage('dashboard');
          }}
        />
      </>
    );
  }

  const visibleNav = NAV_ITEMS.filter((item) => {
    if (item.adminOnly) return user.roleName === 'ADMIN';
    return hasModuleAccess(user, item.module, 'view');
  });

  const groups = Array.from(new Set(visibleNav.map((i) => i.group)));
  const currentItem = NAV_ITEMS.find((i) => i.id === activePage) || visibleNav[0];

  const navigateTo = (pageId: string) => {
    setActivePage(pageId);
    setSidebarOpen(false);
  };

  const renderPage = () => {
    switch (activePage) {
      case 'dashboard':
        return <DashboardPage onNavigate={navigateTo} />;
      case 'medicines':
        return <MedicinesPage user={user} />;
      case 'billing':
        return (
          <BillingPage
            user={user}
            onNavigate={navigateTo}
            pendingBarcodeToAdd={pendingBarcode}
            onClearPendingBarcode={() => setPendingBarcode(null)}
          />
        );
      case 'invoices':
        return <InvoicesPage user={user} />;
      case 'inventory':
        return <InventoryPage user={user} />;
      case 'expiry':
        return <ExpiryPage user={user} />;
      case 'barcodes':
        return (
          <BarcodePage
            onSendToBilling={(code) => {
              setPendingBarcode(code);
              setActivePage('billing');
            }}
          />
        );
      case 'purchases':
        return <PurchasesPage user={user} />;
      case 'suppliers':
        return <SuppliersPage user={user} />;
      case 'customers':
        return <CustomersPage user={user} />;
      case 'payments':
        return <PaymentsPage user={user} />;
      case 'prescriptions':
        return <PrescriptionsPage user={user} />;
      case 'reports':
        return <ReportsPage />;
      case 'whatsapp':
        return <WhatsAppPage />;
      case 'notifications':
        return <NotificationsPage onCountChanged={refreshUnreadNotifications} />;
      case 'users':
        return <UsersRolesPage />;
      case 'settings':
        return <SettingsPage darkMode={darkMode} onToggleDark={() => setDarkMode((d) => !d)} />;
      default:
        return <DashboardPage onNavigate={navigateTo} />;
    }
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
        <button
          type="button"
          onClick={() => navigateTo('dashboard')}
          className="flex items-center gap-2.5 text-left cursor-pointer"
        >
          <div className="w-8 h-8 rounded-lg bg-sky-600 text-white flex items-center justify-center shrink-0">
            <Pill className="w-4 h-4" />
          </div>
          <span className="font-display font-bold text-base tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            MedLedger
          </span>
        </button>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {groups.map((grp) => (
          <div key={grp}>
            <p className="px-3 text-[11px] font-semibold text-slate-400 dark:text-slate-500 mb-1.5">{grp}</p>
            <div className="space-y-0.5">
              {visibleNav
                .filter((i) => i.group === grp)
                .map((item) => {
                  const Icon = item.icon;
                  const active = activePage === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigateTo(item.id)}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400'}`} />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.id === 'notifications' && unreadCount > 0 && (
                        <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300">
                          {unreadCount}
                        </span>
                      )}
                    </button>
                  );
                })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-slate-200 dark:border-slate-800 shrink-0">
        <div className="px-3 py-2 mb-2">
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">{user.fullName}</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {user.roleName.replace(/_/g, ' ')} · {user.email}
          </p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
        >
          <LogOut className="w-4 h-4" /> Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <Toaster position="top-right" richColors theme={darkMode ? 'dark' : 'light'} />

      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen no-print">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="fixed inset-0 bg-slate-950/50" onClick={() => setSidebarOpen(false)} />
          <aside className="relative w-72 max-w-[85vw] h-full z-10">{sidebarContent}</aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 px-4 sm:px-6 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 sticky top-0 z-30 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-sm text-slate-500 dark:text-slate-400 truncate">
              <span>MedLedger</span>
              <span className="mx-2">/</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">{currentItem?.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigateTo('notifications')}
              className="relative p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 px-1 min-w-[16px] h-4 rounded-full bg-red-600 text-white text-[10px] font-mono flex items-center justify-center">
                  {unreadCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Toggle theme"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {hasModuleAccess(user, 'billing', 'create') && (
              <button
                type="button"
                onClick={() => navigateTo('billing')}
                className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Receipt className="w-3.5 h-3.5" /> POS Bill
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">{renderPage()}</main>
      </div>
    </div>
  );
}
