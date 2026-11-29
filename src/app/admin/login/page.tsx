import { AdminLogin } from '@/components/admin/AdminLogin';

export const metadata = { title: 'Sign in' };

export default async function AdminLoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  return <AdminLogin next={typeof next === 'string' ? next : ''} />;
}
