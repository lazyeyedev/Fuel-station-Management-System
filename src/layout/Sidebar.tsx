import { NavLink } from 'react-router-dom'
import { Droplet, X } from 'lucide-react'
import { navItems } from '../routes/navItems'
import { useConfigStore } from '../store/configStore'
import { useAuthStore } from '../store/authStore'

interface SidebarProps {
  /** Phones and tablets: whether the slide-in menu is showing */
  open: boolean
  onClose: () => void
}

export default function Sidebar({ open, onClose }: SidebarProps) {
  const station = useConfigStore((s) => s.config?.station)
  const role = useAuthStore((s) => s.user?.role)
  const items = navItems.filter((item) => !item.roles || (role && item.roles.includes(role)))

  return (
    <>
    {/* Dark backdrop behind the menu on phones and tablets */}
    <div
      aria-hidden="true"
      onClick={onClose}
      className={`fixed inset-0 z-40 bg-black/60 transition-opacity lg:hidden ${open ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
    />
    <aside
      id="main-menu"
      aria-label="Main menu"
      className={[
        'app-sidebar fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col border-r border-border bg-surface transition-transform duration-200',
        'lg:sticky lg:top-0 lg:z-auto lg:h-screen lg:w-64 lg:max-w-none lg:translate-x-0 lg:shrink-0',
        open ? 'translate-x-0 shadow-2xl' : '-translate-x-full',
      ].join(' ')}
    >
      <div className="flex items-center gap-2 px-6 py-5 lg:py-6">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/15 text-primary">
          <Droplet size={20} strokeWidth={2.5} />
        </div>
        <div>
          <p className="text-sm font-semibold uppercase leading-none text-text-primary">
            {station?.brandName || station?.name || 'Station'}
          </p>
          <p className="mt-1 text-xs leading-none text-text-secondary">
            {station?.brandName ? station.name : 'Station Manager'}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close menu"
          className="ml-auto flex h-9 w-9 items-center justify-center rounded-xl text-text-secondary hover:text-text-primary lg:hidden"
        >
          <X size={20} />
        </button>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3">
        {items.map(({ label, path, icon: Icon }) => (
          <NavLink
            key={path}
            to={path}
            end={path === '/'}
            onClick={onClose}
            className={({ isActive }) =>
              [
                'flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium transition-colors lg:py-2.5',
                isActive
                  ? 'bg-primary/15 text-primary'
                  : 'text-text-secondary hover:bg-white/5 hover:text-text-primary',
              ].join(' ')
            }
          >
            <Icon size={18} strokeWidth={2} />
            {label}
          </NavLink>
        ))}
      </nav>

      <div className="px-6 py-4 lg:py-6">
        <div className="rounded-xl border border-border bg-bg px-4 py-3">
          <p className="text-xs text-text-secondary">Version</p>
          <p className="text-sm font-medium text-text-primary">1.0.0</p>
        </div>
      </div>
    </aside>
    </>
  )
}
