require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name         = "NitroRepro"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = "https://example.invalid"
  s.license      = package["license"]
  s.authors      = "Repro"

  s.platforms    = { :ios => min_ios_version_supported }
  s.source       = { :git => "https://example.invalid/nitro-repro.git", :tag => "#{s.version}" }

  s.source_files = [
    "ios/**/*.{swift}",
    "ios/**/*.{m,mm}",
    "cpp/**/*.{hpp,cpp}",
  ]

  s.dependency 'React-jsi'
  s.dependency 'React-callinvoker'

  load 'nitrogen/generated/ios/NitroRepro+autolinking.rb'
  add_nitrogen_files(s)

  install_modules_dependencies(s)
end
