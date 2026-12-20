//go:build !windows && !linux

package resources

import "runtime"

func (rm *ResourceMonitor) samplePlatformRAMAndCPU() (uint64, uint64, float64, float64) {
	var memStats runtime.MemStats
	runtime.ReadMemStats(&memStats)
	const totalMb uint64 = 8192
	allocMb := memStats.Alloc / (1024 * 1024)
	if allocMb > totalMb {
		allocMb = totalMb / 2
	}
	availMb := totalMb - allocMb
	ramUsagePct := float64(allocMb) / float64(totalMb) * 100.0
	return totalMb, availMb, ramUsagePct, 20.0
}
