"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useCallback } from "react";
import { useNavigationProgress } from "@/components/providers/navigation-progress";
import { parseIdList } from "@/lib/utils/filter-groups";

/**
 * URL-backed filter state for the list pages: `list(key)` reads a comma-separated id param,
 * `setParams` writes several params at once (an array is joined, empty/null deletes) and navigates
 * through the progress overlay.
 */
export function useUrlFilters() {
  const { navigate } = useNavigationProgress();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const list = useCallback((key: string) => parseIdList(searchParams.get(key)), [searchParams]);

  const setParams = useCallback(
    (changes: Record<string, string | string[] | null>) => {
      const params = new URLSearchParams(searchParams.toString());
      for (const [key, raw] of Object.entries(changes)) {
        const value = Array.isArray(raw) ? raw.join(",") : raw;
        if (!value) params.delete(key);
        else params.set(key, value);
      }
      navigate(`${pathname}?${params.toString()}`);
    },
    [pathname, navigate, searchParams]
  );

  return { searchParams, list, setParams };
}
