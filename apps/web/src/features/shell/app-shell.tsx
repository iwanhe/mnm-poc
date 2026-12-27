'use client';

import AppBar from '@mui/material/AppBar';
import Box from '@mui/material/Box';
import Breadcrumbs from '@mui/material/Breadcrumbs';
import Container from '@mui/material/Container';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import Link from '@mui/material/Link';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import ListSubheader from '@mui/material/ListSubheader';
import SvgIcon from '@mui/material/SvgIcon';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import NextLink from 'next/link';
import { usePathname } from 'next/navigation';
import { type ReactNode, useState } from 'react';
import { locate, type NavigationSection } from './navigation';
import { UserMenu, type UserSummary } from './user-menu';

const WIDTH = 240;

interface Props {
  sections: NavigationSection[];
  user: UserSummary;
  children: ReactNode;
}

export function AppShell({ sections, user, children }: Props) {
  const pathname = usePathname();
  const current = locate(sections, pathname);
  const [open, setOpen] = useState(false);

  const menu = (
    <>
      <Toolbar />
      <Box component="nav" aria-label="Menu utama">
        {sections.map((section) => (
          <List
            key={section.label}
            dense
            aria-label={section.label}
            subheader={
              <ListSubheader component="div" aria-hidden>
                {section.label}
              </ListSubheader>
            }
          >
            {section.items.map((item) => (
              <ListItem key={item.href} disablePadding>
                <ListItemButton
                  component={NextLink}
                  href={item.href}
                  selected={item.href === current?.item.href}
                  aria-current={item.href === pathname ? 'page' : undefined}
                  onClick={() => setOpen(false)}
                >
                  <ListItemText primary={item.label} />
                </ListItemButton>
              </ListItem>
            ))}
          </List>
        ))}
      </Box>
    </>
  );

  return (
    <Box sx={{ display: 'flex' }}>
      <AppBar
        position="fixed"
        sx={{ displayPrint: 'none', zIndex: (theme) => theme.zIndex.drawer + 1 }}
      >
        <Toolbar>
          <IconButton
            color="inherit"
            edge="start"
            aria-label={open ? 'Tutup menu' : 'Buka menu'}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            sx={{ mr: 1, display: { md: 'none' } }}
          >
            <SvgIcon>
              <path d="M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z" />
            </SvgIcon>
          </IconButton>
          <Typography component="div" variant="h6" sx={{ flexGrow: 1 }}>
            MBMS
          </Typography>
          <UserMenu user={user} />
        </Toolbar>
      </AppBar>

      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        sx={{ display: { md: 'none' } }}
        slotProps={{ paper: { sx: { width: WIDTH } } }}
      >
        {menu}
      </Drawer>
      <Drawer
        variant="permanent"
        sx={{
          display: { xs: 'none', md: 'block' },
          displayPrint: 'none',
          width: WIDTH,
          flexShrink: 0,
        }}
        slotProps={{ paper: { sx: { width: WIDTH } } }}
      >
        {menu}
      </Drawer>

      <Box component="main" sx={{ flexGrow: 1, minWidth: 0 }}>
        <Toolbar sx={{ displayPrint: 'none' }} />
        <Container sx={{ py: 3 }}>
          {current && current.item.href !== '/' && (
            <Breadcrumbs
              aria-label="Breadcrumb"
              sx={{ mb: 1, typography: 'body2', displayPrint: 'none' }}
            >
              <Link component={NextLink} href="/" color="inherit">
                Beranda
              </Link>
              <span>{current.section.label}</span>
              {current.item.href === pathname ? (
                <Typography variant="inherit" color="textPrimary" aria-current="page">
                  {current.item.label}
                </Typography>
              ) : (
                <Link component={NextLink} href={current.item.href} color="inherit">
                  {current.item.label}
                </Link>
              )}
            </Breadcrumbs>
          )}
          {children}
        </Container>
      </Box>
    </Box>
  );
}
