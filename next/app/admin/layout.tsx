import type { Metadata } from "next";
import Link from "next/link";
import styles from "./admin.module.css";

export const metadata: Metadata = {
  title: "Pongeki Admin",
  robots: { index: false, follow: false },
};

const NAV_ITEMS = [
  { href: "/admin", label: "ダッシュボード" },
  { href: "/admin/sync", label: "定数同期・承認" },
  { href: "/admin/aliases", label: "alias管理" },
  { href: "/admin/charts", label: "譜面データ" },
  { href: "/admin/logs", label: "ログ" },
];

const AdminLayout = ({ children }: Readonly<{ children: React.ReactNode }>) => {
  return (
    <div className={styles.adminRoot}>
      <header className={styles.header}>
        <span className={styles.logo}>Pongeki Admin</span>
        <nav className={styles.nav}>
          {NAV_ITEMS.map((item) => (
            <Link key={item.href} href={item.href} className={styles.navLink}>
              {item.label}
            </Link>
          ))}
        </nav>
      </header>
      <div className={styles.content}>{children}</div>
    </div>
  );
};

export default AdminLayout;
