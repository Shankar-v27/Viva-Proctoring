//go:build linux

package resources

import (
	"os"
	"strconv"
	"strings"
)

const (
	defaultProcMeminfoPath   = "/proc/meminfo"
	defaultProcStatPath      = "/proc/stat"
	defaultCgroupV2MaxPath   = "/sys/fs/cgroup/memory.max"
	defaultCgroupV2CurrPath  = "/sys/fs/cgroup/memory.current"
)

func (rm *ResourceMonitor) samplePlatformRAMAndCPU() (uint64, uint64, float64, float64) {
	totalMb, availMb, ramUsagePct := sampleLinuxRAMFromPaths(
		defaultProcMeminfoPath,
		defaultCgroupV2MaxPath,
		defaultCgroupV2CurrPath,
	)
	cpuUsagePct := rm.sampleLinuxCPUFromPath(defaultProcStatPath)
	return totalMb, availMb, ramUsagePct, cpuUsagePct
}

func sampleLinuxRAMFromPaths(meminfoPath, cgMaxPath, cgCurrPath string) (uint64, uint64, float64) {
	data, err := os.ReadFile(meminfoPath)
	if err != nil {
		return applyCgroupV2Limit(8192, 4096, cgMaxPath, cgCurrPath)
	}

	var memTotalKb, memAvailKb uint64
	for _, line := range strings.Split(string(data), "\n") {
		fields := strings.Fields(line)
		if len(fields) < 2 {
			continue
		}
		val, parseErr := strconv.ParseUint(fields[1], 10, 64)
		if parseErr != nil {
			continue
		}
		switch fields[0] {
		case "MemTotal:":
			memTotalKb = val
		case "MemAvailable:":
			memAvailKb = val
		}
	}

	totalMb := memTotalKb / 1024
	availMb := memAvailKb / 1024
	if totalMb > 0 && availMb > totalMb {
		availMb = totalMb
	}

	return applyCgroupV2Limit(totalMb, availMb, cgMaxPath, cgCurrPath)
}

func applyCgroupV2Limit(totalMb, availMb uint64, cgMaxPath, cgCurrPath string) (uint64, uint64, float64) {
	if cgLimitBytes, err := os.ReadFile(cgMaxPath); err == nil {
		s := strings.TrimSpace(string(cgLimitBytes))
		if s != "" && s != "max" {
			if limitBytes, err := strconv.ParseUint(s, 10, 64); err == nil {
				limitMb := limitBytes / (1024 * 1024)
				if limitMb > 0 && (totalMb == 0 || limitMb < totalMb) {
					if cgCurrBytes, err := os.ReadFile(cgCurrPath); err == nil {
						if currBytes, err := strconv.ParseUint(strings.TrimSpace(string(cgCurrBytes)), 10, 64); err == nil {
							usedMb := currBytes / (1024 * 1024)
							totalMb = limitMb
							if limitMb > usedMb {
								availMb = limitMb - usedMb
							} else {
								availMb = 0
							}
						}
					}
				}
			}
		}
	}

	if totalMb == 0 {
		return 8192, 4096, 50.0
	}
	if availMb > totalMb {
		availMb = totalMb
	}
	usedPct := float64(totalMb-availMb) / float64(totalMb) * 100.0
	if usedPct < 0 {
		usedPct = 0
	} else if usedPct > 100 {
		usedPct = 100
	}
	return totalMb, availMb, usedPct
}

func (rm *ResourceMonitor) sampleLinuxCPUFromPath(statPath string) float64 {
	data, err := os.ReadFile(statPath)
	if err != nil {
		return 20.0
	}

	for _, line := range strings.Split(string(data), "\n") {
		if !strings.HasPrefix(line, "cpu ") {
			continue
		}
		fields := strings.Fields(line)
		if len(fields) < 5 {
			break
		}
		var total, idle uint64
		for i := 1; i < len(fields); i++ {
			v, parseErr := strconv.ParseUint(fields[i], 10, 64)
			if parseErr != nil {
				continue
			}
			total += v
			if i == 4 || i == 5 { // idle + iowait
				idle += v
			}
		}

		rm.mu.Lock()
		prevT := rm.prevLinuxTotal
		prevI := rm.prevLinuxIdle
		rm.prevLinuxTotal = total
		rm.prevLinuxIdle = idle
		rm.mu.Unlock()

		if prevT == 0 || total <= prevT {
			return 15.0
		}
		dt := float64(total - prevT)
		di := float64(idle - prevI)
		pct := (dt - di) / dt * 100.0
		if pct < 0 {
			pct = 0
		} else if pct > 100 {
			pct = 100
		}
		return pct
	}

	return 20.0
}
