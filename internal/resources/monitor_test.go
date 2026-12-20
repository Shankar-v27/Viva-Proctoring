package resources

import (
	"sync"
	"testing"
	"time"

	"github.com/Vibinchandar2299/Viva-Proctoring/internal/config"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/network"
)

func TestResourceMonitor_LifecycleAndIdempotentStop(t *testing.T) {
	cfg := config.DefaultConfig()
	nm := network.NewNetworkManager()
	rm := NewResourceMonitorWithNetwork(cfg, nm)

	rm.Start(25 * time.Millisecond)
	time.Sleep(60 * time.Millisecond)

	// Calling Stop multiple times must never panic
	rm.Stop()
	rm.Stop()
	rm.Stop()

	state := rm.GetCurrentState()
	if state.RAMTotalMb == 0 {
		t.Errorf("Expected RAMTotalMb > 0, got 0")
	}
	if state.RAMUsage < 0 || state.RAMUsage > 100 {
		t.Errorf("Expected RAMUsage within [0,100], got %f", state.RAMUsage)
	}
	if state.CPUUsage < 0 || state.CPUUsage > 100 {
		t.Errorf("Expected CPUUsage within [0,100], got %f", state.CPUUsage)
	}
	if state.Timestamp == "" {
		t.Errorf("Expected non-empty Timestamp")
	}
}

func TestResourceMonitor_ConcurrentSamplingAndNetworkSync(t *testing.T) {
	cfg := config.DefaultConfig()
	nm := network.NewNetworkManager()
	rm := NewResourceMonitorWithNetwork(cfg, nm)
	defer rm.Stop()

	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			for j := 0; j < 10; j++ {
				if idx%2 == 0 {
					rm.sampleRealHardware()
				} else {
					st := rm.GetCurrentState()
					if st.RAMTotalMb == 0 {
						t.Errorf("Observed zero RAMTotalMb during concurrent sampling")
					}
				}
			}
		}(i)
	}
	wg.Wait()

	nm.SetStatus(config.NetworkDegraded)
	st := rm.GetCurrentState()
	if st.NetworkStatus != config.NetworkDegraded {
		t.Errorf("Expected DEGRADED network status sync, got %s", st.NetworkStatus)
	}
}

func TestResourceMonitor_SimulationOverrideAndPressureLevels(t *testing.T) {
	cfg := config.DefaultConfig()
	nm := network.NewNetworkManager()
	rm := NewResourceMonitorWithNetwork(cfg, nm)
	defer rm.Stop()

	rm.SetSimulationOverride(&ResourceState{
		CPUUsage:       88.0,
		RAMUsage:       90.0,
		RAMTotalMb:     8192,
		RAMAvailableMb: 819,
	})
	nm.SetStatus(config.NetworkOffline)

	sim := rm.GetCurrentState()
	if !sim.IsSimulated {
		t.Errorf("Expected IsSimulated=true")
	}
	if sim.CPUPressure != PressureHigh || sim.RAMPressure != PressureHigh {
		t.Errorf("Expected HIGH CPU & RAM pressure, got CPU=%s RAM=%s", sim.CPUPressure, sim.RAMPressure)
	}
	if sim.NetworkStatus != config.NetworkOffline {
		t.Errorf("Expected empty override NetworkStatus to delegate to NetworkManager (OFFLINE), got %s", sim.NetworkStatus)
	}

	rm.ClearSimulationOverride()
	live := rm.GetCurrentState()
	if live.IsSimulated {
		t.Errorf("Expected IsSimulated=false after ClearSimulationOverride")
	}
}
