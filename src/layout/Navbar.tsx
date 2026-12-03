import { LogOut, Menu, Moon, Sun, UserCircle } from 'lucide-react'
import AlertBell from '../components/alerts/AlertBell'
import SearchHost, { SearchButton, SearchField } from '../components/search/GlobalSearch'
import { Link } from 'react-router-dom'
import { useAuthStore } from '../store/authStore'
import { useThemeStore } from '../store/themeStore'
import { useConfigStore } from '../store/configStore'
import { ROLE_LABEL } from '../utils/roles'

interface NavbarProps {
  menuOpen: boolean
  onMenu: () => void
}

const iconButton =
  'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-bg text-text-secondary transition-colors hover:text-text-primary'

export default function Navbar({ menuOpen, onMenu }: NavbarProps) {
  const station = useConfigStore((s) => s.config?.station)
  const user = useAuthStore((s) => s.user)
  const signOut = useAuthStore((s) => s.signOut)
  const theme = useThemeStore((s) => s.theme)
  const toggleTheme = useThemeStore((s) => s.toggle)
  const themeLabel = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'

  return (
    <header className="app-navbar sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-border bg-surface px-3 sm:px-6">
      <div className="flex min-w-0 items-center gap-3 lg:hidden">
        <button
          type="button"
          onClick={onMenu}
          aria-label="Open menu"
          aria-expanded={menuOpen}
          aria-controls="main-menu"
          className={iconButton}
        >
          <Menu size={20} />
        </button>
        <span className="truncate text-sm font-semibold text-text-primary">
          {station?.name ?? ''}
        </span>
      </div>

      <div className="hidden min-w-0 flex-1 lg:block">
        <SearchField />
      </div>
      <SearchHost />

      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <div className="lg:hidden">
          <SearchButton />
        </div>

        {/* On phones the theme is in My account, to leave room for the station name */}
        <button
          type="button"
          onClick={toggleTheme}
          title={themeLabel}
          aria-label={themeLabel}
          className={`${iconButton} hidden sm:flex`}
        >
          {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        </button>

        <AlertBell />

        <Link
          to="/account"
          title="My account"
          aria-label="My account"
          className="flex h-10 items-center gap-2 rounded-xl border border-border bg-bg px-2 hover:border-primary sm:px-3"
        >
          <UserCircle size={22} className="text-primary" />
          <div className="hidden leading-tight md:block">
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
          className={iconButton}
        >
          <LogOut size={18} />
        </button>
      </div>
    </header>
  )
}
