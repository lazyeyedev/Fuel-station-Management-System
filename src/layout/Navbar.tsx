import { Bell, LogOut, Moon, Search, Sun, UserCircle } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuthStore } from '../store/authStore'
import { useThemeStore } from '../store/themeStore'
import { ROLE_LABEL } from '../utils/roles'

export default function Navbar() {
  const user = useAuthStore((s) => s.user)
  const signOut = useAuthStore((s) => s.signOut)
  const theme = useThemeStore((s) => s.theme)
  const toggleTheme = useThemeStore((s) => s.toggle)
  const themeLabel = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'

  return (
    <header className="flex h-16 shrink-0 items-center justify-between border-b border-border bg-surface px-6">
      <div className="flex w-full max-w-md items-center gap-2 rounded-xl border border-border bg-bg px-3 py-2">
        <Search size={16} className="text-text-secondary" />
        <input
          type="text"
          placeholder="Search"
          className="w-full bg-transparent text-sm text-text-primary placeholder:text-text-secondary focus:outline-none"
        />
      </div>

      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={toggleTheme}
          title={themeLabel}
          aria-label={themeLabel}
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-bg text-text-secondary transition-colors hover:text-text-primary"
        >
          {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        </button>

        <button
          type="button"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-bg text-text-secondary transition-colors hover:text-text-primary"
        >
          <Bell size={18} />
        </button>

        <Link
          to="/account"
          title="My account"
          aria-label="My account"
          className="flex items-center gap-2 rounded-xl border border-border bg-bg px-3 py-1.5 hover:border-primary"
        >
          <UserCircle size={22} className="text-primary" />
          <div className="leading-tight">
            <span className="block text-sm font-medium text-text-primary">
              {user?.fullName}
            </span>
            <span className="block text-xs text-text-secondary">
              {user ? ROLE_LABEL[user.role] : ''}
            </span>
          </div>
        </Link>

        <button
          type="button"
          onClick={signOut}
          title="Sign out"
          aria-label="Sign out"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-bg text-text-secondary transition-colors hover:text-text-primary"
        >
          <LogOut size={18} />
        </button>
      </div>
    </header>
  )
}
