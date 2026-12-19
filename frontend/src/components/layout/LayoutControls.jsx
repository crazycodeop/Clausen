"use client";

import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { usePreferences } from "@/context/PreferencesContext";
import { useTheme } from "@/context/ThemeContext";

/**
 * Adapted from Studio Admin (MIT License) layout-controls.tsx.
 * Lets users customize theme mode, content width, navbar behavior, and sidebar style.
 */
export function LayoutControls() {
  const { theme, setTheme } = useTheme();
  const {
    contentLayout,
    navbarStyle,
    sidebarVariant,
    sidebarCollapsible,
    setPreference,
    resetPreferences,
  } = usePreferences();

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Layout preferences"
          title="Layout preferences"
        >
          <SlidersHorizontal className="size-4" strokeWidth={1.75} />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <div className="flex flex-col gap-4">
          <div className="space-y-1">
            <h4 className="text-sm leading-none font-medium">Preferences</h4>
            <p className="text-xs text-muted-foreground">
              Customize your workspace layout.
            </p>
          </div>

          <div className="space-y-3 **:data-[slot=toggle-group]:w-full **:data-[slot=toggle-group-item]:flex-1 **:data-[slot=toggle-group-item]:text-xs">
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Theme Mode</Label>
              <ToggleGroup
                size="sm"
                spacing={0}
                variant="outline"
                type="single"
                value={theme}
                onValueChange={(val) => val && setTheme(val)}
              >
                <ToggleGroupItem value="light" aria-label="Light mode">
                  Light
                </ToggleGroupItem>
                <ToggleGroupItem value="dark" aria-label="Dark mode">
                  Dark
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Page Layout</Label>
              <ToggleGroup
                size="sm"
                spacing={0}
                variant="outline"
                type="single"
                value={contentLayout}
                onValueChange={(val) => val && setPreference("contentLayout", val)}
              >
                <ToggleGroupItem value="centered" aria-label="Centered layout">
                  Centered
                </ToggleGroupItem>
                <ToggleGroupItem value="full-width" aria-label="Full width layout">
                  Full Width
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Navbar Behavior</Label>
              <ToggleGroup
                size="sm"
                spacing={0}
                variant="outline"
                type="single"
                value={navbarStyle}
                onValueChange={(val) => val && setPreference("navbarStyle", val)}
              >
                <ToggleGroupItem value="sticky" aria-label="Sticky navbar">
                  Sticky
                </ToggleGroupItem>
                <ToggleGroupItem value="scroll" aria-label="Scrolling navbar">
                  Scroll
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Sidebar Style</Label>
              <ToggleGroup
                size="sm"
                spacing={0}
                variant="outline"
                type="single"
                value={sidebarVariant}
                onValueChange={(val) => val && setPreference("sidebarVariant", val)}
              >
                <ToggleGroupItem value="inset" aria-label="Inset sidebar">
                  Inset
                </ToggleGroupItem>
                <ToggleGroupItem value="sidebar" aria-label="Classic sidebar">
                  Sidebar
                </ToggleGroupItem>
                <ToggleGroupItem value="floating" aria-label="Floating sidebar">
                  Floating
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Sidebar Collapse Mode</Label>
              <ToggleGroup
                size="sm"
                spacing={0}
                variant="outline"
                type="single"
                value={sidebarCollapsible}
                onValueChange={(val) => val && setPreference("sidebarCollapsible", val)}
              >
                <ToggleGroupItem value="icon" aria-label="Collapse to icons">
                  Icon
                </ToggleGroupItem>
                <ToggleGroupItem value="offcanvas" aria-label="Collapse off-canvas">
                  OffCanvas
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            <Button
              type="button"
              size="sm"
              variant="outline"
              className="w-full text-xs"
              onClick={resetPreferences}
            >
              Restore Defaults
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
