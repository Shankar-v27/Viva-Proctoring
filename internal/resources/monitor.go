package resources

import (
	"context"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/Vibinchandar2299/Viva-Proctoring/internal/config"
	"github.com/Vibinchandar2299/Viva-Proctoring/internal/network"
)

// PressureLevel categorizes resource saturation
type PressureLevel string

const (
	PressureLow    PressureLevel = "LOW"
	PressureMedium PressureLevel = "MEDIUM"
	PressureHigh   PressureLevel = "HIGH"
)

// ResourceState models the instantaneous hardware & network conditions
type ResourceState struct {
	CPUUsage       float64              `json:"cpuUsage"`       // 0 - 100 percentage
	RAMUsage       float64              `json:"ramUsage"`       // 0 - 100 percentage
	RAMTotalMb     uint64               `json:"ramTotalMb"`     // Total RAM in MB
	RAMAvailableMb uint64               `json:"ramAvailableMb"` // Free/Available RAM in MB
	GPUAvailable   bool                 `json:"gpuAvailable"`
	GPUUsage       float64              `json:"gpuUsage"` // 0 - 100 percentage
	GPUMemoryMb    uint64               `json:"gpuMemoryMb"`
	NetworkStatus  config.NetworkStatus `json:"networkStatus"` // GOOD, DEGRADED, POOR, OFFLINE
	LatencyMs      float64              `json:"latencyMs"`     // Measured or simulated network latency
	BandwidthKbps  float64              `json:"bandwidthKbps"`
	CPUPressure    PressureLevel        `json:"cpuPressure"` // LOW, MEDIUM, HIGH
	RAMPressure    PressureLevel        `json:"ramPressure"` // LOW, MEDIUM, HIGH
	IsSimulated    bool                 `json:"isSimulated"` // Indicates if overrides are active
	Timestamp      string               `json:"timestamp"`
}

// ResourceMonitor periodically samples host metrics and supports simulation hooks
type ResourceMonitor struct {
	mu             sync.RWMutex
	cfg            *config.Config
	netMgr         *network.NetworkManager
	currentState   ResourceState
	overrideState  *ResourceState
	prevIdleTime   uint64
	prevKernelTime uint64
	prevUserTime   uint64
	prevLinuxTotal uint64
	prevLinuxIdle  uint64
	stopChan       chan struct{}
	stopOnce       sync.Once
}

// NewResourceMonitor initializes the monitor
func NewResourceMonitor(cfg *config.Config) *ResourceMonitor {
	rm := &ResourceMonitor{
		cfg:      cfg,
		stopChan: make(chan struct{}),
	}
	rm.sampleRealHardware()
	return rm
}

// NewResourceMonitorWithNetwork initializes the monitor synchronized with NetworkManager
func NewResourceMonitorWithNetwork(cfg *config.Config, netMgr *network.NetworkManager) *ResourceMonitor {
	rm := &ResourceMonitor{
		cfg:      cfg,
		netMgr:   netMgr,
		stopChan: make(chan struct{}),
	}
	rm.sampleRealHardware()
	return rm
}

// SetNetworkManager attaches a NetworkManager so live network state stays synchronized
func (rm *ResourceMonitor) SetNetworkManager(netMgr *network.NetworkManager) {
	rm.mu.Lock()
	rm.netMgr = netMgr
	rm.mu.Unlock()
	rm.sampleRealHardware()
}

// Start begins periodic background sampling
func (rm *ResourceMonitor) Start(interval time.Duration) {
	ticker := time.NewTicker(interval)
	go func() {
		for {
			select {
			case <-ticker.C:
				rm.sampleRealHardware()
			case <-rm.stopChan:
				ticker.Stop()
				return
			}
		}
	}()
}

// Stop terminates the background sampling loop safely (idempotent)
func (rm *ResourceMonitor) Stop() {
	rm.stopOnce.Do(func() {
		close(rm.stopChan)
	})
}

// GetCurrentState returns the current resource metrics (override or live)
func (rm *ResourceMonitor) GetCurrentState() ResourceState {
	rm.mu.RLock()
	defer rm.mu.RUnlock()

	if rm.overrideState != nil {
		res := *rm.overrideState
		if rm.netMgr != nil && res.NetworkStatus == "" {
			res.NetworkStatus, res.LatencyMs, res.BandwidthKbps = rm.netMgr.Snapshot()
		}
		res.Timestamp = time.Now().UTC().Format(time.RFC3339)
		res.CPUPressure = rm.calculateCPUPressure(res.CPUUsage)
		res.RAMPressure = rm.calculateRAMPressure(res.RAMUsage)
		res.IsSimulated = true
		return res
	}

	state := rm.currentState
	if rm.netMgr != nil {
		state.NetworkStatus, state.LatencyMs, state.BandwidthKbps = rm.netMgr.Snapshot()
	}
	state.Timestamp = time.Now().UTC().Format(time.RFC3339)
	state.CPUPressure = rm.calculateCPUPressure(state.CPUUsage)
	state.RAMPressure = rm.calculateRAMPressure(state.RAMUsage)
	return state
}

// SetSimulationOverride activates a mock state for demonstration or testing
func (rm *ResourceMonitor) SetSimulationOverride(override *ResourceState) {
	rm.mu.Lock()
	defer rm.mu.Unlock()
	rm.overrideState = override
}

// ClearSimulationOverride restores real live hardware polling
func (rm *ResourceMonitor) ClearSimulationOverride() {
	rm.mu.Lock()
	defer rm.mu.Unlock()
	rm.overrideState = nil
}

func (rm *ResourceMonitor) calculateCPUPressure(cpu float64) PressureLevel {
	if cpu >= rm.cfg.Thresholds.CPUMediumThreshold {
		return PressureHigh
	}
	if cpu >= rm.cfg.Thresholds.CPULowThreshold {
		return PressureMedium
	}
	return PressureLow
}

func (rm *ResourceMonitor) calculateRAMPressure(ram float64) PressureLevel {
	if ram >= rm.cfg.Thresholds.RAMMediumThreshold {
		return PressureHigh
	}
	if ram >= rm.cfg.Thresholds.RAMLowThreshold {
		return PressureMedium
	}
	return PressureLow
}

// sampleRealHardware performs OS-level sampling via platform-specific build-tagged files
func (rm *ResourceMonitor) sampleRealHardware() {
	totalMb, availMb, ramUsagePct, cpuUsagePct := rm.samplePlatformRAMAndCPU()
	gpuAvailable, gpuUsage, gpuMem := sampleGPU()

	netStatus := config.NetworkGood
	netLat := 24.0
	netBw := 50000.0
	if rm.netMgr != nil {
		netStatus, netLat, netBw = rm.netMgr.Snapshot()
	}

	rm.mu.Lock()
	defer rm.mu.Unlock()

	rm.currentState = ResourceState{
		CPUUsage:       cpuUsagePct,
		RAMUsage:       ramUsagePct,
		RAMTotalMb:     totalMb,
		RAMAvailableMb: availMb,
		GPUAvailable:   gpuAvailable,
		GPUUsage:       gpuUsage,
		GPUMemoryMb:    gpuMem,
		NetworkStatus:  netStatus,
		LatencyMs:      netLat,
		BandwidthKbps:  netBw,
		IsSimulated:    false,
		Timestamp:      time.Now().UTC().Format(time.RFC3339),
	}
}

func sampleGPU() (bool, float64, uint64) {
	// Fast check for nvidia-smi with timeout (gracefully returns false on CPU-only hosts/containers)
	ctx, cancel := context.WithTimeout(context.Background(), 800*time.Millisecond)
	defer cancel()

	cmd := exec.CommandContext(ctx, "nvidia-smi", "--query-gpu=utilization.gpu,memory.total", "--format=csv,noheader,nounits")
	output, err := cmd.Output()
	if err != nil {
		return false, 0, 0
	}

	parts := strings.Split(strings.TrimSpace(string(output)), ",")
	if len(parts) >= 2 {
		util, _ := strconv.ParseFloat(strings.TrimSpace(parts[0]), 64)
		mem, _ := strconv.ParseUint(strings.TrimSpace(parts[1]), 10, 64)
		return true, util, mem
	}

	return true, 0, 0
}
