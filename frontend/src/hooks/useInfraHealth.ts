import { useQuery } from '@tanstack/react-query';
import {
  checkSpringBootHealth,
  fetchPythonInfo,
  getCurrentResources,
  getLiveRoutingMetrics,
  getStudents,
} from '@/lib/api/endpoints';
import { useVivaSocket } from '@/lib/websocket/VivaSocketProvider';

export interface InfraHealthState {
  springBootUp: boolean;
  goRouterUp: boolean;
  pythonAiUp: boolean;
  postgresAccessible: boolean;
  wsStatus: string;
  pythonInfo: Awaited<ReturnType<typeof fetchPythonInfo>>;
  resources: Awaited<ReturnType<typeof getCurrentResources>> | null;
  metrics: Awaited<ReturnType<typeof getLiveRoutingMetrics>> | null;
  isChecking: boolean;
}

export function useInfraHealth(): InfraHealthState {
  const { status: wsStatus } = useVivaSocket();

  const springQuery = useQuery({
    queryKey: ['health', 'spring'],
    queryFn: checkSpringBootHealth,
    refetchInterval: 10000,
    retry: false,
  });

  const dbProbeQuery = useQuery({
    queryKey: ['health', 'db-probe'],
    queryFn: async () => {
      await getStudents();
      return true;
    },
    refetchInterval: 15000,
    retry: false,
  });

  const resourcesQuery = useQuery({
    queryKey: ['resources', 'current'],
    queryFn: getCurrentResources,
    refetchInterval: 5000,
    retry: false,
  });

  const metricsQuery = useQuery({
    queryKey: ['routing', 'live', 'metrics'],
    queryFn: getLiveRoutingMetrics,
    refetchInterval: 5000,
    retry: false,
  });

  const pythonQuery = useQuery({
    queryKey: ['health', 'python-info'],
    queryFn: fetchPythonInfo,
    refetchInterval: 12000,
    retry: false,
  });

  return {
    springBootUp: Boolean(springQuery.data),
    goRouterUp: Boolean(resourcesQuery.isSuccess && metricsQuery.isSuccess),
    pythonAiUp: Boolean(pythonQuery.data),
    postgresAccessible: Boolean(dbProbeQuery.isSuccess),
    wsStatus,
    pythonInfo: pythonQuery.data ?? null,
    resources: resourcesQuery.data ?? null,
    metrics: metricsQuery.data ?? null,
    isChecking: springQuery.isLoading || resourcesQuery.isLoading,
  };
}
