//go:build windows

package resources

import (
	"syscall"
	"unsafe"
)

// Windows MEMORYSTATUSEX struct for kernel32 GlobalMemoryStatusEx
type memoryStatusEx struct {
	dwLength                uint32
	dwMemoryLoad            uint32
	ullTotalPhys            uint64
	ullAvailPhys            uint64
	ullTotalPageFile        uint64
	ullAvailPageFile        uint64
	ullTotalVirtual         uint64
	ullAvailVirtual         uint64
	ullAvailExtendedVirtual uint64
}

func (rm *ResourceMonitor) samplePlatformRAMAndCPU() (uint64, uint64, float64, float64) {
	totalMb, availMb, ramUsagePct := sampleWindowsRAM()
	cpuUsagePct := rm.sampleWindowsCPU()
	return totalMb, availMb, ramUsagePct, cpuUsagePct
}

func sampleWindowsRAM() (uint64, uint64, float64) {
	kernel32 := syscall.NewLazyDLL("kernel32.dll")
	globalMemoryStatusEx := kernel32.NewProc("GlobalMemoryStatusEx")

	var msx memoryStatusEx
	msx.dwLength = uint32(unsafe.Sizeof(msx))

	ret, _, _ := globalMemoryStatusEx.Call(uintptr(unsafe.Pointer(&msx)))
	if ret == 0 {
		return 8192, 4096, 50.0
	}

	totalMb := msx.ullTotalPhys / (1024 * 1024)
	availMb := msx.ullAvailPhys / (1024 * 1024)
	usagePct := float64(msx.dwMemoryLoad)

	return totalMb, availMb, usagePct
}

func (rm *ResourceMonitor) sampleWindowsCPU() float64 {
	kernel32 := syscall.NewLazyDLL("kernel32.dll")
	getSystemTimes := kernel32.NewProc("GetSystemTimes")

	var idleTime, kernelTime, userTime syscall.Filetime
	ret, _, _ := getSystemTimes.Call(
		uintptr(unsafe.Pointer(&idleTime)),
		uintptr(unsafe.Pointer(&kernelTime)),
		uintptr(unsafe.Pointer(&userTime)),
	)

	if ret == 0 {
		return 20.0
	}

	idle := (uint64(idleTime.HighDateTime) << 32) + uint64(idleTime.LowDateTime)
	kernel := (uint64(kernelTime.HighDateTime) << 32) + uint64(kernelTime.LowDateTime)
	user := (uint64(userTime.HighDateTime) << 32) + uint64(userTime.LowDateTime)

	rm.mu.Lock()
	if rm.prevIdleTime == 0 {
		rm.prevIdleTime = idle
		rm.prevKernelTime = kernel
		rm.prevUserTime = user
		rm.mu.Unlock()
		return 15.0
	}

	deltaIdle := idle - rm.prevIdleTime
	deltaKernel := kernel - rm.prevKernelTime
	deltaUser := user - rm.prevUserTime

	rm.prevIdleTime = idle
	rm.prevKernelTime = kernel
	rm.prevUserTime = user
	rm.mu.Unlock()

	totalSystem := deltaKernel + deltaUser
	if totalSystem == 0 {
		return 10.0
	}

	cpuPercent := float64(totalSystem-deltaIdle) / float64(totalSystem) * 100.0
	if cpuPercent < 0 {
		cpuPercent = 0
	} else if cpuPercent > 100 {
		cpuPercent = 100
	}

	return cpuPercent
}
