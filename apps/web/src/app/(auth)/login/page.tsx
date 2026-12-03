import type { Metadata } from 'next';
import { LoginForm } from '@/components/auth/login-form';
import { inviteTokenParam } from '@/lib/invite';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
  return <LoginForm inviteToken={inviteTokenParam((await searchParams).invite)} />;
}
