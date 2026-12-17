import React, { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ShieldCheck, Sun, Moon, Lock, Mail, User, Phone } from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest, setAuthToken, type AuthUser } from '../lib/api';
import { Button, Card, FieldLabel, Input } from './ui/primitives';

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

const bootstrapSchema = z
  .object({
    fullName: z.string().min(2, 'Full name is required'),
    email: z.string().email('Valid email is required'),
    phone: z.string().optional(),
    password: z.string().min(8, 'Password must be at least 8 characters'),
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });

export const AuthScreen: React.FC<{
  darkMode: boolean;
  onToggleDark: () => void;
  onAuthenticated: (user: AuthUser) => void;
}> = ({ darkMode, onToggleDark, onAuthenticated }) => {
  const [checking, setChecking] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [storeName, setStoreName] = useState('MedLedger Care Pharmacy');

  const loginForm = useForm<z.infer<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const setupForm = useForm<z.infer<typeof bootstrapSchema>>({
    resolver: zodResolver(bootstrapSchema),
    defaultValues: { fullName: '', email: '', phone: '', password: '', confirmPassword: '' },
  });

  useEffect(() => {
    apiRequest<{ needsSetup: boolean; storeName: string }>('/api/auth/bootstrap-status')
      .then((res) => {
        setNeedsSetup(res.needsSetup);
        setStoreName(res.storeName);
      })
      .catch((err) => toast.error(err.message))
      .finally(() => setChecking(false));
  }, []);

  const handleLogin = async (values: z.infer<typeof loginSchema>) => {
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      setAuthToken(res.token);
      toast.success(`Welcome back, ${res.user.fullName}`);
      onAuthenticated(res.user);
    } catch (err: any) {
      toast.error(err.message || 'Sign in failed');
    }
  };

  const handleBootstrap = async (values: z.infer<typeof bootstrapSchema>) => {
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/bootstrap', {
        method: 'POST',
        body: JSON.stringify({
          fullName: values.fullName,
          email: values.email,
          phone: values.phone || '',
          password: values.password,
        }),
      });
      setAuthToken(res.token);
      toast.success('Administrator account created and signed in');
      onAuthenticated(res.user);
    } catch (err: any) {
      toast.error(err.message || 'Setup failed');
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-center items-center bg-slate-50 dark:bg-slate-950 px-4 py-12 relative">
      <button
        type="button"
        onClick={onToggleDark}
        className="absolute top-5 right-5 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
        aria-label="Toggle color theme"
      >
        {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
      </button>

      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-sky-600 text-white mb-4">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">{storeName}</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {needsSetup ? 'First-Run Administrator Setup' : 'Pharmacy Billing, FEFO Inventory & GST Console'}
          </p>
        </div>

        <Card className="p-6 sm:p-8">
          {checking ? (
            <div className="py-10 text-center text-sm text-slate-500">Checking workspace status...</div>
          ) : needsSetup ? (
            <form onSubmit={setupForm.handleSubmit(handleBootstrap)} className="space-y-4">
              <div className="p-3 rounded-lg bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-900 text-xs text-sky-800 dark:text-sky-300 leading-relaxed">
                Create the primary Administrator account to unlock your pharmacy workspace. You can add Pharmacists, Billing Staff, and Stock Managers inside Users & Roles afterwards.
              </div>
              <div>
                <FieldLabel required>Full Name</FieldLabel>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <Input className="pl-9" placeholder="Dr. Aarav Kulkarni" {...setupForm.register('fullName')} />
                </div>
                {setupForm.formState.errors.fullName && (
                  <p className="text-xs text-red-600 mt-1">{setupForm.formState.errors.fullName.message}</p>
                )}
              </div>
              <div>
                <FieldLabel required>Admin Email</FieldLabel>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <Input className="pl-9" type="email" placeholder="admin@pharmacy.in" {...setupForm.register('email')} />
                </div>
                {setupForm.formState.errors.email && (
                  <p className="text-xs text-red-600 mt-1">{setupForm.formState.errors.email.message}</p>
                )}
              </div>
              <div>
                <FieldLabel>Mobile Number</FieldLabel>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <Input className="pl-9" placeholder="+91 98201 44510" {...setupForm.register('phone')} />
                </div>
              </div>
              <div>
                <FieldLabel required>Password (min 8 chars)</FieldLabel>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <Input className="pl-9" type="password" placeholder="Create strong password" {...setupForm.register('password')} />
                </div>
                {setupForm.formState.errors.password && (
                  <p className="text-xs text-red-600 mt-1">{setupForm.formState.errors.password.message}</p>
                )}
              </div>
              <div>
                <FieldLabel required>Confirm Password</FieldLabel>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <Input className="pl-9" type="password" placeholder="Repeat password" {...setupForm.register('confirmPassword')} />
                </div>
                {setupForm.formState.errors.confirmPassword && (
                  <p className="text-xs text-red-600 mt-1">{setupForm.formState.errors.confirmPassword.message}</p>
                )}
              </div>
              <Button type="submit" className="w-full" disabled={setupForm.formState.isSubmitting}>
                {setupForm.formState.isSubmitting ? 'Creating Administrator...' : 'Create Admin & Enter Workspace'}
              </Button>
            </form>
          ) : (
            <form onSubmit={loginForm.handleSubmit(handleLogin)} className="space-y-4">
              <div>
                <FieldLabel required>Email Address</FieldLabel>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <Input className="pl-9" type="email" placeholder="staff@pharmacy.in" {...loginForm.register('email')} />
                </div>
                {loginForm.formState.errors.email && (
                  <p className="text-xs text-red-600 mt-1">{loginForm.formState.errors.email.message}</p>
                )}
              </div>
              <div>
                <FieldLabel required>Password</FieldLabel>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <Input className="pl-9" type="password" placeholder="Enter password" {...loginForm.register('password')} />
                </div>
                {loginForm.formState.errors.password && (
                  <p className="text-xs text-red-600 mt-1">{loginForm.formState.errors.password.message}</p>
                )}
              </div>
              <Button type="submit" className="w-full" disabled={loginForm.formState.isSubmitting}>
                {loginForm.formState.isSubmitting ? 'Signing In...' : 'Sign In'}
              </Button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
};
