import type { Metadata } from 'next';
import { LoginForm } from '@/components/auth/login-form';
import { WorkerLoginForm } from '@/components/auth/worker-login-form';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { inviteTokenParam } from '@/lib/invite';

export const metadata: Metadata = { title: 'Sign in' };

/**
 * Admins and managers sign in with email; workers with company code, employee code and PIN.
 * `?company=<code>` opens the Worker tab with the company code filled in.
 */
export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
  const params = await searchParams;
  const inviteToken = inviteTokenParam(params.invite);
  // Invitations are for email accounts: no Worker tab.
  if (inviteToken) return <LoginForm inviteToken={inviteToken} />;

  const company =
    typeof params.company === 'string' && /^[a-z0-9-]{1,60}$/i.test(params.company)
      ? params.company.toLowerCase()
      : undefined;

  return (
    <Tabs defaultValue={company ? 'worker' : 'email'}>
      <TabsList className="w-full">
        <TabsTrigger value="email">Admin / Manager</TabsTrigger>
        <TabsTrigger value="worker">Worker</TabsTrigger>
      </TabsList>
      <TabsContent value="email">
        <LoginForm />
      </TabsContent>
      <TabsContent value="worker">
        <WorkerLoginForm companyCode={company} />
      </TabsContent>
    </Tabs>
  );
}
