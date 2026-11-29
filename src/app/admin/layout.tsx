import type { Metadata, Viewport } from 'next';
import './admin.css';

export const metadata: Metadata = {
  title: 'Shop admin',
  robots: { index: false, follow: false }
};

export const viewport: Viewport = {
  themeColor: '#fbf8f3'
};

export default function AdminLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <div className="adm">{children}</div>;
}
