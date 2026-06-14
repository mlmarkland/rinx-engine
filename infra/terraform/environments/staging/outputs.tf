output "api_url" {
  description = "Public HTTPS URL for the targeting API"
  value       = "https://${var.api_hostname}"
}

output "alb_dns_name" {
  description = "ALB DNS name — Cloudflare CNAME target for api.rinx.win"
  value       = aws_lb.api.dns_name
}

output "alb_zone_id" {
  description = "ALB Route53 zone ID (for alias records if not using Cloudflare proxy)"
  value       = aws_lb.api.zone_id
}

output "ecr_repository_url" {
  description = "ECR repo URL — docker push target"
  value       = aws_ecr_repository.targeting_api.repository_url
}

output "ecs_cluster_name" {
  value = aws_ecs_cluster.api.name
}

output "ecs_service_name" {
  value = aws_ecs_service.targeting_api.name
}

output "acm_certificate_arn" {
  value = aws_acm_certificate.api.arn
}

output "acm_dns_validation_records" {
  description = "Add these CNAME records in Cloudflare DNS to validate the ACM cert (before HTTPS listener works)"
  value = [
    for dvo in aws_acm_certificate.api.domain_validation_options : {
      name  = dvo.resource_record_name
      type  = dvo.resource_record_type
      value = dvo.resource_record_value
    }
  ]
}

output "cloudflare_dns" {
  description = "After cert is validated and ECS is healthy, add this CNAME in Cloudflare"
  value = {
    type   = "CNAME"
    name   = "api"
    target = aws_lb.api.dns_name
    proxy  = true
    ssl    = "Full (strict)"
  }
}

output "staff_url" {
  description = "Staff nocoDB URL (when enable_nocodb=true)"
  value       = var.enable_nocodb ? "https://${var.staff_hostname}" : null
}

output "staff_alb_dns_name" {
  description = "Staff ALB DNS — Cloudflare CNAME target for staff.rinx.win"
  value       = var.enable_nocodb ? aws_lb.staff[0].dns_name : null
}

output "staff_acm_dns_validation_records" {
  description = "ACM validation CNAMEs for staff.rinx.win"
  value = var.enable_nocodb ? [
    for dvo in aws_acm_certificate.staff[0].domain_validation_options : {
      name  = dvo.resource_record_name
      type  = dvo.resource_record_type
      value = dvo.resource_record_value
    }
  ] : []
}

output "cloudflare_staff_dns" {
  description = "After staff cert validates, add this CNAME in Cloudflare"
  value = var.enable_nocodb ? {
    type   = "CNAME"
    name   = "staff"
    target = aws_lb.staff[0].dns_name
    proxy  = false
    ssl    = "Full (strict)"
  } : null
}

output "deploy_commands" {
  description = "Order of operations after terraform apply"
  value = <<-EOT
    1. Add ACM validation CNAMEs from acm_dns_validation_records (Cloudflare DNS, DNS only / grey cloud)
    2. Wait for aws_acm_certificate_validation.api to complete (re-run apply if needed)
    3. pwsh scripts/push-targeting-api-ecr.ps1
    4. aws ecs update-service --cluster ${aws_ecs_cluster.api.name} --service ${aws_ecs_service.targeting_api.name} --force-new-deployment
    5. curl https://${var.api_hostname}/v1/health
    6. Cloudflare CNAME api -> ${aws_lb.api.dns_name} (proxied orange cloud)
  EOT
}