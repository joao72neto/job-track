import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { googleDriveService } from "@/src/services/googleDrive.service";
import { useAuth } from "@/src/contexts/auth.context";
import { Job } from "../jobs.types";

import isEqual from "lodash/isEqual";

export const useGoogleDrive = (localJobs: Job[]) => {
  const { googleToken } = useAuth();
  const queryClient = useQueryClient();

  const {
    data: remoteData,
    isFetching: isFetchingRemote,
    refetch: refetchRemote,
  } = useQuery({
    queryKey: ["google-drive-data"],
    queryFn: async () => {
      const fileId = await googleDriveService.findBackupFile();
      if (!fileId) return null;
      return await googleDriveService.downloadFile(fileId);
    },
    enabled: !!googleToken,
    retry: 1,
  });

  const isSynced = useMemo(() => {
    if (!googleToken || isFetchingRemote) return null;
    if (!remoteData && localJobs.length === 0) return true;
    if (!remoteData) return false;

    const normalize = (jobs: Job[]) =>
      [...jobs]
        .map((job) => ({
          id: job.id,
          company: job.company,
          role: job.role,
          platform: job.platform,
          date: job.date,
          status: job.status,
          notes: job.notes,
          link: job.link ?? "",
        }))
        .sort((a, b) => a.id.localeCompare(b.id));

    return isEqual(normalize(localJobs), normalize(remoteData ?? []));
  }, [localJobs, remoteData, googleToken, isFetchingRemote]);

  const pushMutation = useMutation({
    mutationFn: async (data: any) => {
      const fileId = await googleDriveService.findBackupFile();
      await googleDriveService.uploadFile(data, fileId || undefined);
    },
    onSuccess: (data) => {
      queryClient.setQueryData(["google-drive-data"], data);
    },
  });

  const pullMutation = useMutation({
    mutationFn: async () => {
      const fileId = await googleDriveService.findBackupFile();
      if (!fileId) {
        throw new Error("Nenhum backup encontrado no Google Drive.");
      }
      return await googleDriveService.downloadFile(fileId);
    },
    onSuccess: (data) => {
      queryClient.setQueryData(["google-drive-data"], data);
    },
  });

  return {
    pushToDrive: pushMutation.mutateAsync,
    pullFromDrive: pullMutation.mutateAsync,
    checkSyncStatus: refetchRemote,
    isSyncing:
      isFetchingRemote || pushMutation.isPending || pullMutation.isPending,
    isSynced,
  };
};
