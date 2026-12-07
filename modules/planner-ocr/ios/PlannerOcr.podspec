Pod::Spec.new do |s|
  s.name           = 'PlannerOcr'
  s.version        = '0.1.0'
  s.summary        = 'On-device planner OCR via Apple Vision'
  s.description    = 'Local Korean/English text recognition for ephemeral planner photos'
  s.author         = 'lightinblue'
  s.homepage       = 'https://github.com/lightinblue/layering'
  s.platforms      = {
    :ios => '16.4',
    :tvos => '16.4'
  }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
