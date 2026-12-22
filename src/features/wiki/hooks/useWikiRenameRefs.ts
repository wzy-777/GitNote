import { useMutation, useQueryClient } from "@tanstack/react-query";
import { wikiApi } from "@/api";

/** 重命名/移动后重写全库双链引用。 */
export function useWikiRenameRefs() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ oldNames, newName }: { oldNames: string[]; newName: string }) =>
      wikiApi.rewriteReferences(oldNames, newName),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["wiki"] });
      void queryClient.invalidateQueries({ queryKey: ["wiki-mentions"] });
      void queryClient.invalidateQueries({ queryKey: ["notes"] });
      void queryClient.invalidateQueries({ queryKey: ["search"] });
    },
  });
}
